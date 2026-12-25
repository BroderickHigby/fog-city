// What flies: the parts of a robot that blew up (and their way back), its fire (blast.js), sparks, bolts and flashes,
// the robots' eyes and the guns that open out of their arms. Fixed pools, nine draws in all and none while no gun is out. No light is added to the scene: a change in the set of
// lights makes three.js rebuild every material (see the frame rate notes), so a flash is drawn, not lit.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createBlasts } from './blast.js';

const PARTS = [
  // [shape, x (right), y, z (forward), size x y z, tone]: where each part sits on a standing robot
  ['box', 0, 1.66, .02, .16, .15, .19, .62], ['box', 0, 1.54, .05, .11, .08, .12, .3], ['box', .09, 1.33, 0, .17, .16, .19, .5], ['box', -.09, 1.33, 0, .17, .16, .19, .42], ['box', 0, 1.18, 0, .25, .11, .17, .34], ['rod', 0, 1.05, 0, .12, .16, .12, .12], ['box', 0, .97, 0, .28, .11, .17, .3],
  ['rod', .25, 1.28, .02, .10, .30, .10, .55], ['rod', -.25, 1.28, .02, .10, .30, .10, .55], ['rod', .30, 1.0, .06, .08, .28, .08, .4], ['rod', -.30, 1.0, .06, .08, .28, .08, .4],
  ['rod', .10, .72, 0, .13, .42, .13, .5], ['rod', -.10, .72, 0, .13, .42, .13, .5], ['rod', .10, .29, 0, .10, .42, .10, .45], ['rod', -.10, .29, 0, .10, .42, .10, .45],
  ['box', .12, 1.36, .10, .13, .12, .02, .7], ['box', -.12, 1.30, .10, .12, .14, .02, .75], ['box', .1, 1.1, -.1, .15, .12, .02, .65],
];
const ROBOTS = 26, SPARKS = 720, BEAMS = 56, EYES = 110, ARMS = 12, PETALS = 3;
const BOLT = Object.freeze({ speed: 150, long: 1.3 }); // the player's bolts of light: m/s and m
const BLUE = [.35, 1.5, 5], RED = [5, .75, .16];
const HIDE = new T.Matrix4().makeScale(0, 0, 0);

export function createEffects(scene, random = Math.random) {
  const group = new T.Group(); group.name = 'uprising:effects'; group.visible = false; scene.add(group);
  const metal = new T.MeshStandardMaterial({ color: 0xffffff, metalness: .82, roughness: .38 });
  const perKind = { box: PARTS.filter((p) => p[0] === 'box').length, rod: PARTS.filter((p) => p[0] === 'rod').length };
  const pool = (geometry, material, n, name) => {
    const m = new T.InstancedMesh(geometry, material, n);
    m.name = 'uprising:' + name; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(m);
    return m;
  };
  const box = pool(new RoundedBoxGeometry(1, 1, 1, 2, .09), metal, ROBOTS * perKind.box, 'plates');
  const rod = pool(new T.CapsuleGeometry(.5, .6, 3, 8).scale(1, 1 / 1.6, 1), metal, ROBOTS * perKind.rod, 'limbs');
  for (const m of [box, rod]) m.setColorAt(0, new T.Color(1, 1, 1));
  const blasts = createBlasts(random); group.add(blasts.group);
  const eyes = pool(new T.SphereGeometry(1, 8, 6), new T.MeshBasicMaterial({ color: 0xff3a14, toneMapped: false }), EYES, 'eyes');

  // The gun in a robot's arm: a barrel with coils that slides out of the forearm, and three plates that open round it. Along -z.
  const tube = (r0, l, z) => new T.CylinderGeometry(r0, r0, l, 10).rotateX(Math.PI / 2).translate(0, 0, z);
  const barrels = pool(mergeGeometries([tube(.026, .34, -.17), tube(.040, .03, -.10), tube(.040, .03, -.17), tube(.040, .03, -.24), tube(.034, .05, -.33)]), metal, ARMS, 'barrels'); barrels.setColorAt(0, new T.Color(1, 1, 1));
  const petals = pool(new RoundedBoxGeometry(.075, .014, .20, 1, .005).translate(0, 0, .10), metal, ARMS * PETALS, 'petals'); petals.setColorAt(0, new T.Color(1, 1, 1));
  let arms = 0;

  // Sparks: each a short streak of light along its way (blast.js draws them).
  const sp = { at: new Float32Array(SPARKS * 3), v: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), of: new Float32Array(SPARKS).fill(1), tint: new Float32Array(SPARKS * 3), floor: new Float32Array(SPARKS), next: 0, live: 0 };

  const o = new T.Object3D(), m = new T.Matrix4(), color = new T.Color(), v = new T.Vector3(), w = new T.Vector3(), end = new T.Vector3(), q = new T.Quaternion(), turn = new T.Quaternion(), tilt = new T.Quaternion(), e = new T.Euler();
  const wrecks = [], shots = []; let eyeCount = 0;

  function spark(x, y, z, n, { speed = 5, up = 2, tint = [4, 1.9, .45], life = .5, dir = null, floor = y - 1.2 } = {}) {
    for (let i = 0; i < n; i++) {
      const k = sp.next; sp.next = (sp.next + 1) % SPARKS;
      const a = random() * Math.PI * 2, c = random() * 2 - 1, s = Math.sqrt(1 - c * c), g = speed * (.35 + random());
      sp.at.set([x, y, z], k * 3);
      sp.v.set([Math.cos(a) * s * g + (dir?.x ?? 0), c * g * .7 + up * random() + (dir?.y ?? 0), Math.sin(a) * s * g + (dir?.z ?? 0)], k * 3);
      sp.life[k] = sp.of[k] = life * (.5 + random()); sp.floor[k] = floor;
      sp.tint.set(tint, k * 3);
    }
  }
  /** Where part i of the robot stands when the robot is whole. */
  function seat(i, r, outV, outQ) {
    const p = PARTS[i], fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
    outV.set(r.x - fz * p[1] + fx * p[3], r.y + p[2], r.z + fx * p[1] + fz * p[3]);
    outQ.setFromAxisAngle(v.set(0, 1, 0), -r.heading);
  }
  function broke(r, vx, vz, size = 1) {
    let wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) { if (wrecks.length >= ROBOTS) wrecks.shift(); wrecks.push(wreck = { id: r.id }); }
    Object.assign(wreck, { r, t: 0, back: null, still: false });
    wreck.parts = PARTS.map((p, i) => {
      const at = new T.Vector3(), rot = new T.Quaternion(); seat(i, r, at, rot);
      const force = .35 + random() * .9;
      return { at, rot, v: new T.Vector3(vx * force + (random() - .5) * 11, 2.6 + random() * 7 + Math.hypot(vx, vz) * .16, vz * force + (random() - .5) * 11), hot: 1, trail: random() < .3,
        spin: new T.Vector3(random() - .5, random() - .5, random() - .5).multiplyScalar(34), floor: r.y + Math.min(p[4], p[6]) * .5, rest: false, from: null };
    });
    blasts.boom(r.x, r.y, r.z, { vx, vz, size });
    spark(r.x, r.y + 1.2, r.z, 46, { speed: 11, up: 6, floor: r.y, life: .9 });
    spark(r.x, r.y + 1.2, r.z, 8, { speed: 4, up: 3, tint: [.5, 1.6, 3], floor: r.y, life: .9 });
  }
  /** The parts rise and find their places again within `seconds`. */
  function gather(r, seconds) {
    const wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) return;
    wreck.back = { t: 0, of: Math.max(.05, seconds) }; wreck.still = false;
    for (const p of wreck.parts) p.from = { at: p.at.clone(), rot: p.rot.clone() };
  }
  function whole(r) {
    const i = wrecks.findIndex((x) => x.id === r.id);
    if (i >= 0) wrecks.splice(i, 1);
    spark(r.x, r.y + 1.1, r.z, 10, { speed: 2.5, tint: [3, .9, .2], floor: r.y, life: .35 });
  }
  /** A shot drawn from a to b: a bolt of light that flies there, a thin streak, or (arc) a bent blue one that stays. */
  function shot(a, b, { arc = false, wide = .012, ray = false } = {}) {
    if (ray) { const l = a.distanceTo(b); shots.push({ a: a.clone(), b: b.clone(), t: 0, life: Math.max(.05, l / BOLT.speed), wide: .042, tint: BLUE, ray: true }); return; }
    const tint = arc ? [.7, 1.9, 4] : [3.2, 2.1, .9];
    if (!arc) { shots.push({ a: a.clone(), b: b.clone(), t: 0, life: .07, wide, tint }); }
    else {
      const n = 5; let last = a.clone();
      for (let i = 1; i <= n; i++) {
        const p = a.clone().lerp(b, i / n); if (i < n) p.add(v.set(random() - .5, random() - .5, random() - .5).multiplyScalar(.5));
        shots.push({ a: last, b: p, t: 0, life: .16, wide: .022, tint }); last = p.clone();
      }
    }
    if (shots.length > BEAMS - 6) shots.splice(0, shots.length - BEAMS + 6);
  }
  function flash(at, dir, size = 1, tint = [4, 2.4, .8]) {
    shots.push({ a: at.clone().addScaledVector(dir, -.03), b: at.clone().add(v.copy(dir).multiplyScalar(.2 * size)), t: 0, life: .05, wide: .075 * size, tint });
    for (let i = 0; i < 5; i++) shots.push({ a: at.clone(), b: at.clone().add(v.copy(dir).multiplyScalar(.13 * size).add(w.set(random() - .5, random() - .5, random() - .5).multiplyScalar(.42 * size))), t: 0, life: .04, wide: .012 * size, tint });
  }
  /** Where a bolt of light lands: a short blue burst. */
  function splash(x, y, z, floor) {
    blasts.puff('flash', x, y, z, { life: .09, size: .75, to: .4 }); spark(x, y, z, 9, { speed: 4.5, up: 2, tint: [.6, 2, 4.4], life: .3, floor });
  }
  /** A robot's bolts, each frame: red, slow enough to see and to step away from. `ahead`: s since the last tick. */
  function bolts(list, ahead) {
    for (const b of list) {
      const x = b.x + b.vx * ahead, y = b.y + b.vy * ahead, z = b.z + b.vz * ahead, k = Math.min(.055, b.t);
      blasts.beam(w.set(x - b.vx * k, y - b.vy * k, z - b.vz * k), v.set(x, y, z), .055, ...RED);
      if (random() < .3) spark(x, y, z, 1, { speed: .5, up: .4, tint: RED, life: .25, floor: y - 1.4 });
    }
  }
  /** The gun in a robot's arm: at the wrist `at`, along `dir` (unit), `open` 0..1, `charge` 0..1 the light in its mouth, `kick` 0..1. */
  function arm(at, dir, open, charge, kick, right) {
    if (arms >= ARMS) return;
    q.setFromUnitVectors(v.set(0, 0, -1), dir); o.position.copy(at).addScaledVector(dir, -.2 + .24 * open - .09 * kick); o.quaternion.copy(q); o.scale.set(1, 1, .5 + .5 * open); o.updateMatrix();
    barrels.setMatrixAt(arms, o.matrix); barrels.setColorAt(arms, color.setRGB(.5 + charge * 2.4, .5 + charge * .35, .52));
    for (let i = 0; i < PETALS; i++) {
      // (hinged at the wrist: flat along the arm, then out like a flower)
      q.setFromUnitVectors(v.set(0, 0, -1), dir); o.quaternion.copy(q).multiply(turn.setFromAxisAngle(v.set(0, 0, 1), i / PETALS * Math.PI * 2 + .5)).multiply(turn.setFromAxisAngle(v.set(1, 0, 0), -(.05 + open * .42)));
      o.position.set(0, .040 + .006 * open, 0).applyQuaternion(turn.copy(q).multiply(tilt.setFromAxisAngle(v.set(0, 0, 1), i / PETALS * Math.PI * 2 + .5))).add(at).addScaledVector(dir, -.02); o.scale.setScalar(1); o.updateMatrix();
      petals.setMatrixAt(arms * PETALS + i, o.matrix); petals.setColorAt(arms * PETALS + i, color.setRGB(.62, .64, .67));
    }
    arms++;
    if (charge > .05) { w.copy(at).addScaledVector(dir, -.02 + .42 * open - .09 * kick); eye(w.x, w.y, w.z, .012 + .034 * charge * (.85 + .15 * random())); blasts.beam(v.copy(w).addScaledVector(dir, -.02), end.copy(w).addScaledVector(dir, .02), .018 + .026 * charge, RED[0] * charge, RED[1] * charge, RED[2] * charge); }
  }
  function beginEyes() { eyeCount = 0; }
  function eye(x, y, z, size) {
    if (eyeCount >= EYES) return;
    m.makeScale(size, size, size).setPosition(x, y, z); eyes.setMatrixAt(eyeCount++, m);
  }

  function frame(dt) {
    group.visible = Boolean(wrecks.length || shots.length || eyeCount || eyes.count || sp.live || arms || blasts.live || sp.life.some((l) => l > 0));
    if (!group.visible) { arms = 0; blasts.frame(dt); return; }
    barrels.count = arms; petals.count = arms * PETALS;
    for (const mesh of [barrels, petals]) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    arms = 0;
    eyes.count = eyeCount; eyes.instanceMatrix.needsUpdate = true; eyeCount = 0; // (told anew each frame)
    // --- parts
    let nb = 0, nr = 0;
    for (const wreck of wrecks) {
      wreck.t += dt; let moving = false;
      const back = wreck.back; if (back) back.t = Math.min(back.of, back.t + dt);
      wreck.parts.forEach((p, i) => {
        const [kind, , , , sx, sy, sz, tone] = PARTS[i];
        if (back) {
          const u = Math.min(1, Math.max(0, back.t / back.of * 1.35 - (i % 5) * .08)), k = u * u * (3 - 2 * u);
          seat(i, wreck.r, w, q);
          p.at.lerpVectors(p.from.at, w, k); p.at.y += Math.sin(k * Math.PI) * .5; p.rot.slerpQuaternions(p.from.rot, q, k);
        } else if (!p.rest) {
          moving = true; p.hot = Math.max(0, p.hot - dt * .8);
          if (p.trail && wreck.t < 1.1) { spark(p.at.x, p.at.y, p.at.z, 1, { speed: .5, up: .2, life: .45, floor: p.floor }); if (random() < dt * 11) blasts.puff('smoke', p.at.x, p.at.y, p.at.z, { vy: .3, life: .8, size: .22, to: .8 }); }
          p.v.y -= 9.81 * dt; p.at.addScaledVector(p.v, dt);
          q.setFromEuler(e.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt)); p.rot.premultiply(q);
          if (p.at.y < p.floor) {
            p.at.y = p.floor;
            if (p.v.y < -2.2 && random() < .5) spark(p.at.x, p.at.y + .02, p.at.z, 3, { speed: 1.6, up: 1.5, life: .25, floor: p.floor });
            p.v.y = p.v.y < -.7 ? -p.v.y * .42 : 0; p.v.x *= .7; p.v.z *= .7; p.spin.multiplyScalar(.5);
            if (!p.v.y && Math.hypot(p.v.x, p.v.z) < .25) { p.rest = true; }
          }
        }
        o.position.copy(p.at); o.quaternion.copy(p.rot); o.scale.set(sx, sy, sz); o.updateMatrix();
        const mesh = kind === 'box' ? box : rod, at = kind === 'box' ? nb++ : nr++;
        mesh.setMatrixAt(at, o.matrix); mesh.setColorAt(at, color.setRGB(tone * .8 + p.hot ** 3 * 2.2, tone * .82 + p.hot ** 3 * .45, tone * .85));
      });
      wreck.still = !moving && !back;
    }
    box.count = nb; rod.count = nr;
    for (const mesh of [box, rod]) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    // --- shots
    for (let i = shots.length - 1; i >= 0; i--) if ((shots[i].t += dt) > shots[i].life + dt) shots.splice(i, 1);
    for (const s of shots) {
      let k = Math.max(0, 1 - s.t / (s.life + .02));
      if (s.ray) {
        w.copy(s.b).sub(s.a); const l = w.length() || .001, to = Math.min(l, 1.3 + s.t * BOLT.speed), from = Math.max(0, to - BOLT.long);
        blasts.beam(v.copy(s.a).addScaledVector(w, from / l), end.copy(s.a).addScaledVector(w, to / l), s.wide, ...s.tint);
      } else blasts.beam(s.a, s.b, s.wide, s.tint[0] * k, s.tint[1] * k, s.tint[2] * k);
    }
    blasts.frame(dt);
    // --- sparks
    let live = 0;
    for (let k = 0; k < SPARKS; k++) {
      if (sp.life[k] <= 0) continue;
      sp.life[k] -= dt; const j = k * 3;
      if (sp.life[k] <= 0) continue;
      live++; sp.v[j + 1] -= 9.81 * dt;
      sp.at[j] += sp.v[j] * dt; sp.at[j + 1] += sp.v[j + 1] * dt; sp.at[j + 2] += sp.v[j + 2] * dt;
      if (sp.at[j + 1] < sp.floor[k]) { sp.at[j + 1] = sp.floor[k]; sp.v[j + 1] *= -.4; sp.v[j] *= .6; sp.v[j + 2] *= .6; }
      const fade = Math.exp(-dt * 2.2); sp.tint[j] *= fade; sp.tint[j + 1] *= fade * .98; sp.tint[j + 2] *= fade * .96;
    }
    sp.live = live;
    blasts.sparks((from, to, tint) => {
      let n = 0;
      if (live) for (let k = 0; k < SPARKS; k++) {
        if (sp.life[k] <= 0) continue;
        const j = k * 3, i = n * 3, q4 = n * 4, long = .022, thin = Math.min(1, sp.life[k] / sp.of[k] * 1.6);
        to[i] = sp.at[j]; to[i + 1] = sp.at[j + 1]; to[i + 2] = sp.at[j + 2];
        from[q4] = sp.at[j] - sp.v[j] * long; from[q4 + 1] = sp.at[j + 1] - sp.v[j + 1] * long; from[q4 + 2] = sp.at[j + 2] - sp.v[j + 2] * long; from[q4 + 3] = .0014 + .0032 * thin;
        tint[i] = sp.tint[j]; tint[i + 1] = sp.tint[j + 1]; tint[i + 2] = sp.tint[j + 2]; n++;
      }
      return n;
    });
  }
  for (const mesh of [box, rod, eyes, barrels, petals]) mesh.setMatrixAt(0, HIDE);
  return { group, spark, broke, gather, whole, shot, splash, bolts, arm, flash, beginEyes, eye, frame, boom: blasts.boom, set day(v) { blasts.day = v; }, clear() { blasts.clear(); wrecks.length = shots.length = 0; eyeCount = 0; sp.life.fill(0); },
    info: () => ({ wrecks: wrecks.length, shots: shots.length, sparks: sp.live, eyes: eyes.count }),
    dispose() { group.removeFromParent(); blasts.dispose(); for (const x of group.children) { if (!x.geometry) continue; x.geometry.dispose(); x.material.dispose(); x.dispose?.(); } } };
}
