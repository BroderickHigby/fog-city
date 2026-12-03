// Race Dax: the race's own effects and the race camera cue (race plan 2.9; drive notes 2026-11-29,
// item 6, "when I turn, the graphics for drifting don't look great"). Render time only: nothing here
// feeds the sim. Each part is one instanced draw (pass-culled) or one DOM layer:
//  - Tyre smoke and spray (tyre-smoke.mjs, drawn by tyre-smoke-view.js; third pass, "too heavy ...
//    circular puffs ... you should still be able to see the car"): two thin dense streams from just
//    behind the rear tyres that stay where they were made, low on the road, and swell and thin as the
//    car drives away from them; soft eroded billows, not discs, lit by the sun and the sky; spray on a
//    wet road. The player's own smoke is never drawn over his car (the stencil) and thins round it.
//  - Tyre marks: dark rubber from the rear wheels through a drift (and the fronts, lighter), laid
//    on the road and left there (a ring of 1,400 marks, the oldest go first).
//  - Sparks: streaks off the car's side on a wall scrape or a hard hit, flying back and falling.
//  - Spray: in the wet, a sheet of mist off each tyre at speed, wide off the rear wheels in a drift.
//  - Boost flame: two cones and a glow at the rear bumper while a burst fires (the player's and Dax's).
//  - Speed lines: one screen layer, from 35 m/s up and on a boost.
//  - The camera cue for waterfront/chase.js (follow.race): in a race the FOV and boom spread over
//    0 to 54 m/s; a burst kicks the FOV +7 degrees in 0.25 s (out in 0.6 s) and the boom +0.6 m;
//    a drift follows the velocity by 0.6 (capped at 0.45 rad), slides the camera 0.35 m to the
//    outside and shakes it a little. prefers-reduced-motion: half the kick, no shake, no slide.
//  - The body's lean in a drift (lean()): roll to the outside, 2.5 to 5 degrees by the drift level.
import * as T from 'three';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { createSmoke, emitTyres, stopTyres, stepSmoke } from './tyre-smoke.mjs';
import { createSmokeView } from './tyre-smoke-view.js';

export const FX = Object.freeze({
  /** The field's other cars: no smoke from a car past `smokeFar` m from the camera (each keeps at most TYRE_SMOKE.caps.other particles). */
  smokeFar: 160,
  marks: Object.freeze({ count: 1400, width: .24, min: .22, max: 2.2, front: .45 }),
  sparks: Object.freeze({ count: 120, life: .42, perHit: 26, speed: 9 }),
  lean: Object.freeze({ base: .044, perLevel: .015, rate: 5 }),
  lines: Object.freeze({ from: 35, to: 54, most: .35, boost: .6 }),
  slide: .35,
});
// (the rear wheels: a little inside the body's corners, metres from the centre)
const REAR = 1.33, FRONT = 1.3, TRACK = .78;

function flameGroup(hex) {
  const g = new T.Group();
  const mat = new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: .85, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  const core = new T.MeshBasicMaterial({ color: '#fff4d6', transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  const glow = new T.SpriteMaterial({ map: glowTexture(), color: hex, transparent: true, opacity: .7, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  // (each cone's base sits at the rear bumper and it trails backward: +z of the car group)
  const cone = (r, h) => { const geo = new T.ConeGeometry(r, h, 12, 1, true); geo.translate(0, h / 2, 0); geo.rotateX(Math.PI / 2); return geo; };
  for (const side of [-1, 1]) {
    const outer = new T.Mesh(cone(.19, 1.25), mat);
    outer.position.set(side * .42, .42, 2.3);
    const inner = new T.Mesh(cone(.09, .7), core);
    inner.position.set(side * .42, .42, 2.3);
    const halo = new T.Sprite(glow);
    halo.position.set(side * .42, .42, 2.45);
    halo.scale.setScalar(.9);
    g.add(outer, inner, halo);
  }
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
/** A rubber mark's edge: dark in the middle, soft at its two sides, a faint tread. */
function markTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = 32; c.height = 64;
  const g = c.getContext('2d');
  const e = g.createLinearGradient(0, 0, 32, 0);
  e.addColorStop(0, 'rgba(255,255,255,0)'); e.addColorStop(.2, 'rgba(255,255,255,.9)'); e.addColorStop(.8, 'rgba(255,255,255,.9)'); e.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = e; g.fillRect(0, 0, 32, 64);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,.25)';
  for (let y = 0; y < 64; y += 8) g.fillRect(4, y, 24, 2);
  const t = new T.CanvasTexture(c);
  t.wrapT = T.RepeatWrapping;
  return t;
}
/** The speed lines: streaks from the screen's edges toward its centre, drawn once. */
function speedLinesLayer() {
  const doc = globalThis.document;
  if (!doc?.body) return null;
  const c = doc.createElement('canvas');
  c.width = 1024; c.height = 640;
  const g = c.getContext('2d');
  let seed = 7;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 150; i++) {
    const a = rand() * Math.PI * 2, r0 = 260 + rand() * 120, r1 = r0 + 120 + rand() * 260, w = .6 + rand() * 1.8;
    const x0 = 512 + Math.cos(a) * r0 * 1.25, y0 = 320 + Math.sin(a) * r0 * .8, x1 = 512 + Math.cos(a) * r1 * 1.25, y1 = 320 + Math.sin(a) * r1 * .8;
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, `rgba(255,255,255,${.35 + rand() * .5})`);
    g.strokeStyle = lg; g.lineWidth = w;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  const el = doc.createElement('div');
  el.id = 'race-speed-lines';
  el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;mix-blend-mode:screen;background-size:100% 100%;background-repeat:no-repeat';
  el.style.backgroundImage = 'url(' + c.toDataURL() + ')';
  doc.body.append(el);
  return el;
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
 * createRaceFx(scene, camera, ground): ground(x, z) is the road's height (the marks lie on it).
 */
export function createRaceFx(scene, camera = null, ground = null, puddleAt) {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const registry = scene?.isScene ? passCullFor(scene) : null;
  const M = FX.marks, K = FX.sparks;
  // Smoke and spray: the particles (pure) and their two draws, the player's own kept off his car.
  const smokeSim = createSmoke(11), smokeView = createSmokeView(scene, camera);
  // Marks: flat quads on the road, dark rubber (not lit: rubber is dark in any light).
  const markGeo = new T.PlaneGeometry(1, 1);
  markGeo.rotateX(-Math.PI / 2);
  const marks = pool(scene, registry, markGeo, new T.MeshBasicMaterial({ color: '#ffffff', map: markTexture(), transparent: true, opacity: .78, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), M.count, 'race:tyre-marks');
  marks.renderOrder = 1;
  // Sparks: thin additive streaks.
  const sparkGeo = new T.PlaneGeometry(1, 1);
  const sparks = pool(scene, registry, sparkGeo, new T.MeshBasicMaterial({ color: '#ffd38a', transparent: true, opacity: 1, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, side: T.DoubleSide }), K.count, 'race:sparks');
  const flames = { player: flameGroup('#5ad1ff'), dax: flameGroup('#ff5fb4') };
  scene.add(flames.player, flames.dax);
  const lines = speedLinesLayer();
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), dir = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const colour = new T.Color(), grey = new T.Color('#d4d5d3'), rubber = new T.Color('#0b0b0c'), zero = new T.Matrix4().makeScale(0, 0, 0);
  const cue = { on: 0, kick: 0, drift: 0, shake: 0, slide: 0, side: 0, reduced };
  const sparkList = [];
  let seconds = 0, markAt = 0, marksLaid = 0, rng = 11, lastContact = 0;
  const lastWheel = new Map(); // per car and wheel: the last mark point
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };

  /** A wheel's world point: `along` m forward and `side` m right of the car's centre. */
  const wheelAt = (car, along, side) => {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    return { x: car.x + fx * along - fz * side, z: car.z + fz * along + fx * side };
  };
  /** Rubber from a drifting car's wheels: a mark from the last point to this one, per wheel. */
  function marksFrom(key, car, drifting, dt) {
    const wheels = drifting ? [[-REAR, -TRACK, 1], [-REAR, TRACK, 1], [FRONT, -TRACK, M.front], [FRONT, TRACK, M.front]] : [];
    for (let k = 0; k < 4; k++) {
      const id = key + ':' + k;
      if (!wheels[k]) { lastWheel.delete(id); continue; }
      const [along, side, dark] = wheels[k], w = wheelAt(car, along, side);
      const y = (ground ? ground(w.x, w.z) : car.y ?? 0) + .02;
      const last = lastWheel.get(id);
      if (!last) { lastWheel.set(id, { ...w, y }); continue; }
      const dx = w.x - last.x, dz = w.z - last.z, len = Math.hypot(dx, dz);
      if (len < M.min) continue;
      if (len <= M.max) {
        p.set((w.x + last.x) / 2, (y + last.y) / 2, (w.z + last.z) / 2);
        q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
        sc.set(M.width, 1, len + .04);
        const i = markAt;
        marks.setMatrixAt(i, m.compose(p, q, sc));
        marks.setColorAt(i, colour.copy(rubber).lerp(grey, 1 - dark));
        markAt = (markAt + 1) % M.count;
        marksLaid++;
      }
      lastWheel.set(id, { ...w, y });
    }
  }
  /** Sparks off the side that met the wall. */
  function sparksFrom(car, hit) {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
    const side = hit.side || 1, v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
    const n = Math.min(K.perHit, Math.round(8 + hit.speed * 2.5));
    for (let i = 0; i < n; i++) {
      const along = (rand() - .3) * 2.2;
      const x = car.x + fx * along + rx * side * .95, z = car.z + fz * along + rz * side * .95;
      const s = K.speed * (.4 + rand()), back = -(.3 + rand() * .5);
      if (sparkList.length >= K.count) sparkList.shift();
      sparkList.push({ x, y: (car.y ?? 0) + .25 + rand() * .3, z, vx: fx * (v * .5 + back * s) + rx * side * s * .5, vz: fz * (v * .5 + back * s) + rz * side * s * .5, vy: 1 + rand() * 3, age: 0, life: K.life * (.6 + rand() * .8) });
    }
  }

  function placeFlame(g, pose, on) {
    g.visible = Boolean(on && pose);
    if (!g.visible) return;
    g.position.set(pose.x, pose.y, pose.z);
    g.rotation.set(0, -pose.heading, 0);
    const flicker = .8 + .35 * Math.sin(seconds * 47 + pose.x) * Math.sin(seconds * 31) + .15 * Math.sin(seconds * 91);
    for (const c of g.children) if (!c.isSprite) c.scale.set(1, 1, (on > 1 ? 1.5 : 1) * flicker); else c.scale.setScalar((on > 1 ? 1.25 : .9) * (.85 + .3 * flicker));
  }

  /** A car's tyres this frame: smoke while it drifts (or spins), spray on a wet road. */
  function tyres(key, pose, drifting, loose, wet, dt) {
    if (!drifting && !loose && wet < .2) { stopTyres(smokeSim, key); return; }
    emitTyres(smokeSim, key, pose, { smoking: drifting || loose, loose, wet, ground, puddleAt, dt });
  }

  let leanRoll = 0;
  return {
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
     * water film 0..1), hit ({ speed, side } on a tick the player's car met a wall or a car, or null) }.
     */
    update(dt, s) {
      seconds += dt;
      const car = s.car;
      const wet = s.wet ?? 0;
      const playerDrift = car && s.drift?.phase === 'drift' && Math.hypot(car.speed ?? 0, car.lateral ?? 0) > 8;
      if (car) {
        tyres('player', car, playerDrift, false, wet, dt);
        marksFrom('player', car, playerDrift, dt);
        if (s.hit && s.hit.speed > 1.2 && seconds - lastContact > .05) { sparksFrom(car, s.hit); lastContact = seconds; }
      }
      const dax = s.dax, daxDrift = dax && s.daxDrift?.phase === 'drift' && Math.hypot(dax.speed ?? 0, dax.lateral ?? 0) > 8;
      if (dax) {
        tyres('dax', dax, daxDrift, Boolean(s.daxLoose), wet, dt);
        marksFrom('dax', dax, daxDrift || s.daxLoose, dt);
      } else marksFrom('dax', {}, false, dt);
      // The rest of the field: smoke and marks of their own (none from a car past FX.smokeFar m from the camera).
      for (const o of s.others ?? []) {
        const p0 = o.pose, ov = Math.hypot(p0.speed ?? 0, p0.lateral ?? 0), od = o.drift?.phase === 'drift' && ov > 8;
        const far = camera ? Math.hypot(p0.x - camera.position.x, p0.z - camera.position.z) > FX.smokeFar : false;
        if (far) stopTyres(smokeSim, o.key); else tyres(o.key, p0, od, Boolean(o.loose), wet, dt);
        marksFrom(o.key, p0, od || o.loose, dt);
      }
      // The smoke and spray: they age, swell, thin and drift; then drawn.
      stepSmoke(smokeSim, dt);
      smokeView.update(smokeSim, car);
      // Sparks: fly, fall, die; each a streak along its motion.
      for (let i = sparkList.length - 1; i >= 0; i--) { const k = sparkList[i]; k.age += dt; if (k.age >= k.life) sparkList.splice(i, 1); }
      sparkList.forEach((k, n) => {
        k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.vy -= 9.8 * dt;
        const sp = Math.hypot(k.vx, k.vy, k.vz), len = Math.min(.6, sp * .03), life = 1 - k.age / k.life;
        p.set(k.x, k.y, k.z);
        // (the quad's long side along the spark's motion)
        q.setFromUnitVectors(up, dir.set(k.vx, k.vy, k.vz).normalize());
        sc.set(.04 * life + .012, len, 1);
        sparks.setMatrixAt(n, m.compose(p, q, sc));
        sparks.setColorAt(n, colour.setRGB(1, .55 + .4 * life, .2 + .5 * life));
      });
      for (let n = sparkList.length; n < K.count; n++) if (sparks.userData.used?.has(n)) sparks.setMatrixAt(n, zero);
      sparks.userData.used = new Set(sparkList.map((_, n) => n));
      if (camera) q.copy(camera.quaternion);
      placeFlame(flames.player, car, s.boost);
      placeFlame(flames.dax, s.dax, s.daxBoost);
      // The camera cue: blends with 0.5 s; the boost kick in over 0.25 s and out over 0.6 s.
      const toward = (v, target, inS, outS) => v + (target - v) * (1 - Math.exp(-dt * 3 / (target > v ? inS : outS)));
      cue.on = toward(cue.on, s.racing ? 1 : 0, .5, .5);
      cue.kick = toward(cue.kick, s.boost ? 1 : 0, .25, .6);
      cue.drift = toward(cue.drift, playerDrift ? 1 : 0, .25, .5);
      // (a drift slides the camera a little to the outside of the turn; side +1: the drift turns right)
      cue.side = toward(cue.side, playerDrift ? (s.drift?.side ?? 0) : 0, .3, .5);
      cue.slide = reduced ? 0 : -FX.slide * cue.side * cue.on;
      const speed = Math.abs(car?.speed ?? 0);
      cue.shake = reduced ? 0 : ((s.boost ? .3 : speed > 40 ? .15 : 0) + (playerDrift ? .12 + .04 * (s.drift?.level ?? 0) : 0) + (s.hit && s.hit.speed > 3 ? Math.min(1.2, s.hit.speed * .12) : 0)) * cue.on;
      cue.seconds = seconds;
      // Speed lines: from 35 m/s, more on a boost.
      if (lines) {
        const L = FX.lines, v = Math.hypot(car?.speed ?? 0, car?.lateral ?? 0);
        const want = (s.racing ? Math.max(0, Math.min(1, (v - L.from) / (L.to - L.from))) * L.most + (s.boost ? L.boost * Math.min(1, v / 25) : 0) : 0) * (reduced ? .5 : 1);
        const now = Number(lines.dataset.o ?? 0), next = now + (want - now) * (1 - Math.exp(-dt * 8));
        if (Math.abs(next - now) > .004 || (want === 0 && now !== 0)) { const o = next < .01 && want === 0 ? 0 : next; lines.dataset.o = String(o); lines.style.opacity = o.toFixed(3); }
      }
    },
    /**
     * The drawn body's lean in a drift (main.js, before the car is drawn): its springs' roll plus a
     * roll to the outside of the drift, 2.5 to 5 degrees by the level, eased in and out. Render only.
     */
    lean(susp, drift, dt) {
      const want = drift?.phase === 'drift' ? -(drift.side ?? 0) * (FX.lean.base + FX.lean.perLevel * (drift.level ?? 0)) : 0;
      leanRoll += (want - leanRoll) * (1 - Math.exp(-dt * FX.lean.rate));
      if (Math.abs(leanRoll) < 1e-4 || !susp) return susp;
      return { ...susp, roll: (susp.roll ?? 0) + leanRoll };
    },
    info: () => ({ puffs: smokeSim.list.length, smoke: smokeSim.list.filter((f) => f.kind === 'smoke').length, spray: smokeSim.list.filter((f) => f.kind === 'spray').length,
      own: smokeView.info(),
      marks: marksLaid, sparks: sparkList.length, flame: flames.player.visible, daxFlame: flames.dax.visible, lean: leanRoll,
      lines: Number(lines?.dataset.o ?? 0), cue: { ...cue } }),
  };
}
