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
const ROBOTS = 26, SPARKS = 720, BEAMS = 90, EYES = 110, ARMS = 12, PETALS = 3, STUMPS = 48;
/** The parts that come off, as pieces of PARTS, and their joint: [pieces, to the right, up]. */
const LIMBS = { head: [[0, 1], 0, 1.52], chest: [[15, 16], 0, 1.3], armR: [[7, 9], .2, 1.38], armL: [[8, 10], -.2, 1.38], legR: [[11, 13], .1, .9], legL: [[12, 14], -.1, .9] };
const THEIRS = .22; // half the width of a robot's shot of green fire (m)
const RED = [5, .75, .16], GREEN = [.5, 4.2, .7];
const HIDE = new T.Matrix4().makeScale(0, 0, 0);

/** A piece of a limb, 1 m long and 1 m thick (scaled to its size): a thin shaft and a piston between two joints, with a shell round it. */
function limbShape() {
  const ring = (radius, height, y, x = 0, z = 0) => new T.CylinderGeometry(radius, radius, height, 9).translate(x, y, z);
  return mergeGeometries([
    ring(.20, .92, 0), ring(.07, .7, 0, .30, .1), ring(.07, .7, 0, -.26, .2),
    ring(.40, .07, .42), ring(.36, .05, .32), ring(.38, .07, -.42), ring(.33, .05, -.34),
    new T.CylinderGeometry(.5, .40, .46, 9, 1, false, -.4, 4.1).translate(0, .05, 0),
    new T.CylinderGeometry(.24, .24, .7, 9).rotateZ(Math.PI / 2).scale(1, .32, 1).translate(0, .44, 0),
  ]);
}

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
  const rod = pool(limbShape(), metal, ROBOTS * perKind.rod + STUMPS, 'limbs');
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
  const wrecks = [], shots = []; let eyeCount = 0, more = false, stumps = 0, clock = 0; const ends = [];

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
  /** What lies or flies of a robot: an entry for each of PARTS, null for those that are still on it. */
  function wreckOf(r) {
    let wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) { if (wrecks.length >= ROBOTS) wrecks.shift(); wrecks.push(wreck = { id: r.id, parts: PARTS.map(() => null) }); }
    return Object.assign(wreck, { r, t: 0, back: null, still: false, sink: null });
  }
  function loose(i, r, vx, vz, wild, up, trail) {
    const at = new T.Vector3(), rot = new T.Quaternion(), p = PARTS[i]; seat(i, r, at, rot); at.y -= r.drop ?? 0;
    const force = .35 + random() * .9;
    return { at, rot, v: new T.Vector3(vx * force + (random() - .5) * wild, up + random() * up * 2.4 + Math.hypot(vx, vz) * .16, vz * force + (random() - .5) * wild), hot: 1, trail: random() < trail,
      spin: new T.Vector3(random() - .5, random() - .5, random() - .5).multiplyScalar(34), floor: r.y + Math.min(p[4], p[6]) * .5, rest: false, from: null };
  }
  /** One part is shot off: it flies away on fire, out of a burst at its joint, and the robot stands there without it. */
  function tear(r, part, vx, vz) {
    const wreck = wreckOf(r), [ids, right, height] = LIMBS[part], fx = Math.sin(r.heading), fz = -Math.cos(r.heading), out = part === 'chest' ? 0 : Math.sign(right) * 3.5;
    for (const i of ids) wreck.parts[i] ??= loose(i, r, vx * 2.2 - fz * out, vz * 2.2 + fx * out, 3.5, part === 'head' ? 3.4 : 1.9, .75);
    const x = r.x - fz * right + fx * .1, y = r.y + height - (r.drop ?? 0), z = r.z + fx * right + fz * .1;
    blasts.puff('flash', x, y, z, { life: .08, size: .6, to: .4 });
    for (let i = 0; i < 3; i++) blasts.puff('fire', x, y, z, { vx: (random() - .5) * 3 - fz * out * .4, vy: .6 + random() * 2, vz: (random() - .5) * 3 + fx * out * .4, life: .16 + random() * .16, size: .14, to: .42 + random() * .24 });
    blasts.puff('smoke', x, y, z, { vy: 1, life: .7, size: .12, to: .5, wait: .1 });
    spark(x, y, z, 26, { speed: 7, up: 4, life: .6, floor: r.y, dir: { x: -fz * out, y: 1, z: fx * out } });
  }
  function broke(r, vx, vz, size = 1, quiet = false) {
    const wreck = wreckOf(r);
    // (what was shot off before lies where it fell; everything else goes now)
    wreck.parts = wreck.parts.map((p, i) => (r.lost && p) || loose(i, r, vx, vz, 11, 2.6, .3));
    if (quiet) return;
    blasts.boom(r.x, r.y, r.z, { vx, vz, size });
    spark(r.x, r.y + 1.2, r.z, 46, { speed: 11, up: 6, floor: r.y, life: .9 });
    spark(r.x, r.y + 1.2, r.z, 8, { speed: 4, up: 3, tint: [.5, 1.6, 3], floor: r.y, life: .9 });
  }
  /** Scrap for a robot that was nobody: its parts, lying about the place where it will stand. */
  function scrap(r) {
    broke(r, 0, 0, 1, true);
    for (const p of wrecks.find((x) => x.id === r.id).parts) {
      const a = random() * Math.PI * 2, d = .3 + random() * 1.3;
      p.at.set(r.x + Math.cos(a) * d, p.floor, r.z + Math.sin(a) * d); p.hot = 0; p.trail = false; p.rest = true;
    }
    spark(r.x, r.y + .2, r.z, 14, { speed: 2, up: 4, tint: RED, floor: r.y, life: .8 });
  }
  /** Cleared away: the parts sink and are gone. */
  function sweep(r) { const w = wrecks.find((x) => x.id === r.id); if (w) w.sink = 0; }
  /** The parts rise and find their places again within `seconds`. */
  function gather(r, seconds) {
    const wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) return;
    wreck.back = { t: 0, of: Math.max(.05, seconds) }; wreck.still = false;
    for (const p of wreck.parts) if (p) p.from = { at: p.at.clone(), rot: p.rot.clone() };
  }
  function whole(r) {
    const i = wrecks.findIndex((x) => x.id === r.id);
    if (i >= 0) wrecks.splice(i, 1);
    spark(r.x, r.y + 1.1, r.z, 10, { speed: 2.5, tint: [3, .9, .2], floor: r.y, life: .35 });
  }
  /** A shot drawn from a to b: (look: guns.mjs) a tracer round that flies there, over a road at `floor`; a thin streak, or (arc) a bent blue one that stays. */
  function shot(a, b, { arc = false, wide = .012, look = null, floor = null } = {}) {
    if (look) { shots.push({ a: a.clone(), b: b.clone(), t: 0, life: Math.max(.03, a.distanceTo(b) / look.speed), look, lit: 0, floor }); return; }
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
  /** The mouth of the ray gun as a shot leaves: a short round flash of its light with small bright points, on the ground too. `size`: 1 for a fast round. */
  function muzzle(at, dir, look, size = 1, floor = null) {
    blasts.puff('blueflash', at.x + dir.x * .06, at.y + dir.y * .06, at.z + dir.z * .06, { life: .055, size: .85 * size, to: .4 * size });
    for (let i = 0; i < 5; i++) {
      w.set(random() - .5, random() - .5, random() - .5).addScaledVector(dir, .25).normalize().multiplyScalar((.10 + random() * .16) * size);
      shots.push({ a: at.clone(), b: at.clone().add(w), t: 0, life: .03, wide: .008 * size, tint: look.light });
    }
    if (floor !== null) blasts.puff('bluesheen', at.x + dir.x, floor + .05, at.z + dir.z, { life: .09, size: 3.4 * size, to: 2.6 * size });
    if (random() < .22 * size) blasts.puff('wisp', at.x, at.y, at.z, { vx: dir.x, vy: .5, vz: dir.z, life: .6, size: .1, to: .6 });
  }
  /** A heavy shot gathers in the mouth of the gun, k 0..1: told each frame. */
  function gathering(at, dir, look, k) {
    v.copy(at).addScaledVector(dir, .05); const r = .012 + .055 * k * (.9 + .2 * random());
    blasts.beam(w.copy(v).addScaledVector(dir, -.01), end.copy(v).addScaledVector(dir, .01), r, look.light[0], look.light[1], look.light[2]);
    for (let i = 0; i < 3; i++) if (random() < k) { w.set(random() - .5, random() - .5, random() - .5).normalize().multiplyScalar(.10 + .2 * k * random()).add(v); blasts.beam(v, w, .006, look.light[0], look.light[1], look.light[2]); }
  }
  /** Where a round lands: a white flash, orange sparks, and on metal a burst of fire. */
  function splash(x, y, z, floor, { size = 1, metal = true } = {}) {
    blasts.puff('blueflash', x, y, z, { life: .08, size: 1.1 * size, to: .5 * size });
    spark(x, y, z, Math.round(11 * size), { speed: 5 * size, up: 2, life: .3, floor });
    if (metal) { if (random() < .5) blasts.puff('fire', x, y, z, { vx: (random() - .5) * 2, vy: .6 + random() * 1.2, vz: (random() - .5) * 2, life: .14 + random() * .1, size: .1 * size, to: (.24 + random() * .14) * size }); }
    else blasts.puff('wisp', x, y + .1, z, { vy: .5, life: .7, size: .2, to: .8 });
  }
  /** A robot on fire (r.fire 0..1), each frame: flames head to foot that trail behind it as it runs, embers and black smoke. `m`: how far off it is. */
  function burn(r, dt, m) {
    const k = r.fire, near = m < 25 ? 1 : m < 50 ? .5 : .2, y = r.y - r.drop;
    blasts.pyre(r.x, y, r.z, k, (r.id * .137) % 1, -r.vx * .12, -r.vz * .12);
    // (tongues that tear off at the top, and black smoke)
    if (random() < dt * 6 * k * near) blasts.puff('fire', r.x + (random() - .5) * .4, y + 1.7 + random() * .5, r.z + (random() - .5) * .4, { vx: r.vx * .5, vy: 1.4 + random(), vz: r.vz * .5, life: .22 + random() * .2, size: .14, to: .34 + random() * .2 });
    if (random() < dt * 9 * k * (near + .1)) blasts.puff('soot', r.x + (random() - .5) * .5, y + 1.9 + random() * .4, r.z + (random() - .5) * .5, { vx: r.vx * .4 + .5, vy: 1.7 + random(), vz: r.vz * .4, life: 1.5 + random(), size: .5, to: 1.9 + random() });
    if (random() < dt * 14 * k * near) spark(r.x + (random() - .5) * .4, y + .6 + random(), r.z + (random() - .5) * .4, 1, { speed: .8, up: 3, life: .8, floor: r.y });
    if (random() < dt * 9 * k) blasts.puff('sheen', r.x, r.y + .05, r.z, { life: .2, size: 2.6 + random(), to: 3 });
  }
  /** A robot's shots, each frame: green fire, slow enough to see and to step away from. `ahead`: s since the last tick. */
  function bolts(list, ahead) {
    for (const b of list) {
      const x = b.x + b.vx * ahead, y = b.y + b.vy * ahead, z = b.z + b.vz * ahead, k = Math.min(.055, b.t);
      const own = Math.abs(Math.sin(b.vx * 12.99 + b.vz * 78.23 + b.vy * 37.7)) * 43.7 % 1;
      blasts.flame(w.set(x - b.vx * k, y - b.vy * k, z - b.vz * k), v.set(x, y, z), THEIRS, own, { green: true });
      if (random() < .3) spark(x, y, z, 1, { speed: .5, up: .4, tint: GREEN, life: .3, floor: y - 1.4 });
      if (random() < .3) blasts.puff('wisp', w.x, w.y, w.z, { vy: .4, life: .6, size: .25, to: .8 });
      if (random() < .3) blasts.puff('greensheen', x, y - 1.25, z, { life: .16, size: 3, to: 2.4 });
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
    if (charge > .05) { w.copy(at).addScaledVector(dir, -.02 + .42 * open - .09 * kick); eye(w.x, w.y, w.z, .012 + .034 * charge * (.85 + .15 * random())); blasts.beam(v.copy(w).addScaledVector(dir, -.02), end.copy(w).addScaledVector(dir, .02), .018 + .026 * charge, GREEN[0] * charge, GREEN[1] * charge, GREEN[2] * charge); }
  }
  /** The torn end where a part was: a dark piece of the joint that glows and spits sparks. Told anew each frame. */
  function stump(at, dir, id, part) {
    if (stumps >= STUMPS) return;
    const s = ends[stumps++] ??= { at: new T.Vector3(), q: new T.Quaternion(), hot: 0 };
    s.at.copy(at).addScaledVector(dir, .035); s.q.setFromUnitVectors(v.set(0, 1, 0), dir); s.hot = .5 + .5 * Math.sin(clock * 11 + id * 2.1);
    if (random() < .10) spark(at.x + dir.x * .1, at.y + dir.y * .1, at.z + dir.z * .1, 2, { speed: 1.6, up: 1.2, life: .3, dir: { x: dir.x * 1.5, y: dir.y, z: dir.z * 1.5 } });
  }
  function beginEyes() {
    stumps = 0; eyeCount = 0; }
  function eye(x, y, z, size) {
    if (eyeCount >= EYES) return;
    m.makeScale(size, size, size).setPosition(x, y, z); eyes.setMatrixAt(eyeCount++, m);
  }

  function frame(dt) {
    group.visible = Boolean(more || stumps || wrecks.length || shots.length || eyeCount || eyes.count || sp.live || arms || blasts.live || sp.life.some((l) => l > 0));
    if (!group.visible) { arms = 0; blasts.frame(dt); return; }
    barrels.count = arms; petals.count = arms * PETALS;
    for (const mesh of [barrels, petals]) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    arms = 0;
    eyes.count = eyeCount; eyes.instanceMatrix.needsUpdate = true; eyeCount = 0; // (told anew each frame)
    clock += dt;
    // --- parts
    let nb = 0, nr = 0;
    for (let i = 0; i < stumps; i++) { const s = ends[i]; o.position.copy(s.at); o.quaternion.copy(s.q); o.scale.set(.075, .10, .075); o.updateMatrix(); rod.setMatrixAt(nr, o.matrix); rod.setColorAt(nr++, color.setRGB(.3 + s.hot * 1.3, .28 + s.hot * .25, .28)); }
    for (const wreck of wrecks) {
      wreck.t += dt; let moving = false;
      if (wreck.sink !== null) wreck.sink += dt;
      const back = wreck.back; if (back) back.t = Math.min(back.of, back.t + dt);
      wreck.parts.forEach((p, i) => {
        if (!p) return;
        const [kind, , , , sx, sy, sz, tone] = PARTS[i];
        if (back) {
          const u = Math.min(1, Math.max(0, back.t / back.of * 1.35 - (i % 5) * .08)), k = u * u * (3 - 2 * u);
          seat(i, wreck.r, w, q);
          p.at.lerpVectors(p.from.at, w, k); p.at.y += Math.sin(k * Math.PI) * .5; p.rot.slerpQuaternions(p.from.rot, q, k);
        } else if (!p.rest) {
          moving = true; p.hot = Math.max(0, p.hot - dt * 1.5);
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
        o.position.copy(p.at); if (wreck.sink !== null) o.position.y -= wreck.sink * .35;
        o.quaternion.copy(p.rot); o.scale.set(sx, sy, sz); o.updateMatrix();
        const mesh = kind === 'box' ? box : rod, at = kind === 'box' ? nb++ : nr++;
        mesh.setMatrixAt(at, o.matrix); mesh.setColorAt(at, color.setRGB(tone * .8 + p.hot ** 3 * 2.2, tone * .82 + p.hot ** 3 * .45, tone * .85));
      });
      wreck.still = !moving && !back;
    }
    for (let i = wrecks.length - 1; i >= 0; i--) if (wrecks[i].sink > 1.6) wrecks.splice(i, 1);
    box.count = nb; rod.count = nr;
    for (const mesh of [box, rod]) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    // --- shots
    for (let i = shots.length - 1; i >= 0; i--) if ((shots[i].t += dt) > shots[i].life + dt) shots.splice(i, 1);
    for (const s of shots) {
      const k = Math.max(0, 1 - s.t / (s.life + .02));
      if (s.look) {
        w.copy(s.b).sub(s.a); const l = w.length() || .001, to = Math.min(l, .5 + s.t * s.look.speed), from = Math.max(0, to - s.look.long);
        s.head = end.copy(s.a).addScaledVector(w, to / l).x;
        blasts.tracer(v.copy(s.a).addScaledVector(w, from / l), end, s.look.wide, s.look.light);
        // (its light on the road, as it goes by)
        if (s.floor !== null) for (; s.lit < to; s.lit += 2.2) blasts.puff('bluesheen', s.a.x + w.x * s.lit / l, s.floor + .05, s.a.z + w.z * s.lit / l, { life: .1, size: 2.4 + s.look.wide * 14, to: 2 });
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
  return { group, spark, muzzle, gathering, burn, broke, tear, stump, scrap, sweep, beam: blasts.beam, gather, whole, shot, splash, bolts, arm, flash, beginEyes, eye, frame, boom: blasts.boom, set day(v) { blasts.day = v; }, clear() { blasts.clear(); wrecks.length = shots.length = 0; eyeCount = 0; sp.life.fill(0); },
    /** Something more that this group shows (the battery packs). */
    set more(v) { more = v; },
    info: () => ({ wrecks: wrecks.length, shots: shots.length, heads: shots.filter((s) => s.look).map((s) => s.head), sparks: sp.live, eyes: eyes.count }),
    dispose() { group.removeFromParent(); blasts.dispose(); for (const x of group.children) { if (!x.geometry) continue; x.geometry.dispose(); x.material.dispose(); x.dispose?.(); } } };
}
