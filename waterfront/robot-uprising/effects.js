// What flies: the parts of a robot that blew up (and their way back), its explosion (explosions.js) and fire (blast.js), sparks, bolts and flashes,
// the robots' eyes and the guns that open out of their arms. Fixed pools, nine draws in all and none while no gun is out. No light is added to the scene: a change in the set of
// lights makes three.js rebuild every material (see the frame rate notes), so a flash is drawn, not lit.
import { TUNE } from './uprising.mjs';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createBlasts } from './blast.js';
import { createExplosions } from './explosions.js';
import { createRayEffects } from './ray-effects.js';
import { leanAt } from './lean.mjs';
import { skyOnSmoke } from './sky-light.mjs';
import { steelAtNight } from './skin.js';

const PARTS = [
  // [shape, x (right), y, z (forward), size x y z, tone]: where each part sits on a standing robot
  ['box', 0, 1.66, .02, .16, .15, .19, .62], ['box', 0, 1.54, .05, .11, .08, .12, .3], ['box', .09, 1.33, 0, .17, .16, .19, .5], ['box', -.09, 1.33, 0, .17, .16, .19, .42], ['box', 0, 1.18, 0, .25, .11, .17, .34], ['rod', 0, 1.05, 0, .12, .16, .12, .12], ['box', 0, .97, 0, .28, .11, .17, .3],
  ['rod', .25, 1.28, .02, .10, .30, .10, .55], ['rod', -.25, 1.28, .02, .10, .30, .10, .55], ['rod', .30, 1.0, .06, .08, .28, .08, .4], ['rod', -.30, 1.0, .06, .08, .28, .08, .4],
  ['rod', .10, .72, 0, .13, .42, .13, .5], ['rod', -.10, .72, 0, .13, .42, .13, .5], ['rod', .10, .29, 0, .10, .42, .10, .45], ['rod', -.10, .29, 0, .10, .42, .10, .45],
  ['box', .12, 1.36, .10, .13, .12, .02, .7], ['box', -.12, 1.30, .10, .12, .14, .02, .75], ['box', .1, 1.1, -.1, .15, .12, .02, .65],
];
const ROBOTS = 26, SPARKS = 1500, BEAMS = 90, EYES = 110, ARMS = 12, PETALS = 3, STUMPS = 48, ARCS = 120, KINKS = 4, ARC = [2.2, 3.2, 7];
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

/** An eye, or the light in an arm's gun: hot in the middle, red at its rim, and it thins out right before the camera. */
const lampMaterial = () => new T.ShaderMaterial({ transparent: true, toneMapped: false,
  vertexShader: `varying float vFace, vNear;
void main() { vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.); vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  vFace = max(0., dot(n, normalize(-at.xyz))); vNear = -at.z; gl_Position = projectionMatrix * at; }`,
  fragmentShader: `varying float vFace, vNear;
void main() { gl_FragColor = vec4(mix(vec3(1., .10, .03), vec3(1., .80, .52), pow(vFace, 5.)), smoothstep(0., .45, vFace) * smoothstep(.5, 1.4, vNear));
  #include <colorspace_fragment>
}` });
/** A block of the body, 1 m each way (scaled to its size): two shells with a gap between them, a frame, pipes and bolt heads. */
function blockShape() {
  const shell = (w, h, d, x, y, z) => new RoundedBoxGeometry(w, h, d, 1, .07).translate(x, y, z), pipe = (r, l, x, y, z, turn = 0) => new T.CylinderGeometry(r, r, l, 7).rotateZ(turn).translate(x, y, z);
  const parts = [
    shell(.94, .42, .9, 0, .27, .03), shell(.8, .30, .98, .05, -.24, 0), shell(.5, .2, .84, -.2, -.42, .02), shell(.24, .5, .2, .4, .02, -.42),
    pipe(.17, .96, 0, 0, .08, Math.PI / 2), pipe(.08, .9, -.3, 0, .42), pipe(.06, .84, .24, .02, .45), pipe(.06, .94, -.36, .04, -.4),
    pipe(.09, .06, .26, .49, .26), pipe(.09, .06, -.26, .49, .26), pipe(.09, .06, .26, .49, -.24), pipe(.09, .06, -.26, .49, -.24),
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** `ground(x, z, y)`: the street near height y; without it everything is flat. */
export function createEffects(scene, random = Math.random, { ground = null } = {}) {
  const group = new T.Group(); group.name = 'uprising:effects'; group.visible = false; scene.add(group);
  const metal = steelAtNight(new T.MeshStandardMaterial({ color: 0xffffff, metalness: .82, roughness: .38 }));
  const perKind = { box: PARTS.filter((p) => p[0] === 'box').length, rod: PARTS.filter((p) => p[0] === 'rod').length };
  const pool = (geometry, material, n, name) => {
    const m = new T.InstancedMesh(geometry, material, n);
    m.name = 'uprising:' + name; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(m);
    return m;
  };
  const box = pool(blockShape(), metal, ROBOTS * perKind.box, 'plates');
  const rod = pool(limbShape(), metal, ROBOTS * perKind.rod + STUMPS, 'limbs');
  for (const m of [box, rod]) m.setColorAt(0, new T.Color(1, 1, 1));
  const blasts = createBlasts(random), ray = createRayEffects(group), booms = createExplosions(group, scene, random); group.add(blasts.group);
  const eyes = pool(new T.SphereGeometry(1, 8, 6), lampMaterial(), EYES, 'eyes');

  // The gun in a robot's arm: a barrel with coils that slides out of the forearm, and three plates that open round it. Along -z.
  const tube = (r0, l, z) => new T.CylinderGeometry(r0, r0, l, 10).rotateX(Math.PI / 2).translate(0, 0, z);
  const barrels = pool(mergeGeometries([tube(.026, .34, -.17), tube(.040, .03, -.10), tube(.040, .03, -.17), tube(.040, .03, -.24), tube(.034, .05, -.33)]), metal, ARMS, 'barrels'); barrels.setColorAt(0, new T.Color(1, 1, 1));
  const petals = pool(new RoundedBoxGeometry(.075, .014, .20, 1, .005).translate(0, 0, .10), metal, ARMS * PETALS, 'petals'); petals.setColorAt(0, new T.Color(1, 1, 1));
  let arms = 0, threads = 0; const thread = new Float32Array(ARCS * 6); // (the small arcs of this frame, end to end)

  // Sparks: each a short streak of light along its way (blast.js draws them).
  const sp = { at: new Float32Array(SPARKS * 3), v: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), of: new Float32Array(SPARKS).fill(1), tint: new Float32Array(SPARKS * 3), floor: new Float32Array(SPARKS), leanX: new Float32Array(SPARKS), leanZ: new Float32Array(SPARKS), next: 0, live: 0 };

  const o = new T.Object3D(), m = new T.Matrix4(), color = new T.Color(), v = new T.Vector3(), w = new T.Vector3(), end = new T.Vector3(), q = new T.Quaternion(), turn = new T.Quaternion(), tilt = new T.Quaternion(), e = new T.Euler();
  let told = null /* how much the sky lights the smoke (sky-light.mjs), when a test says it */; const wrecks = [], fires = [] /* on the street, whose parts are gone (leaveFire) */, shots = []; let eyeCount = 0, more = false, stumps = 0, clock = 0; const ends = [];

  /** Sparks fly from a place and jump on a floor, which may lean (lean.mjs). */
  function spark(x, y, z, n, { speed = 5, up = 2, tint = [4, 1.9, .45], life = .5, dir = null, floor = y - 1.2, lean = null } = {}) {
    for (let i = 0; i < n; i++) {
      const k = sp.next; sp.next = (sp.next + 1) % SPARKS;
      const a = random() * Math.PI * 2, c = random() * 2 - 1, s = Math.sqrt(1 - c * c), g = speed * (.35 + random());
      sp.at.set([x, y, z], k * 3);
      sp.v.set([Math.cos(a) * s * g + (dir?.x ?? 0), c * g * .7 + up * random() + (dir?.y ?? 0), Math.sin(a) * s * g + (dir?.z ?? 0)], k * 3);
      sp.life[k] = sp.of[k] = life * (.5 + random()); sp.leanX[k] = lean?.vx ?? 0; sp.leanZ[k] = lean?.vz ?? 0; sp.floor[k] = floor - sp.leanX[k] * x - sp.leanZ[k] * z;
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
      spin: new T.Vector3(random() - .5, random() - .5, random() - .5).multiplyScalar(34), low: Math.min(p[4], p[6]) * .5, floor: r.y + Math.min(p[4], p[6]) * .5, ask: i % 6, down: false, rest: false, from: null };
  }
  /** The street under a part of the robot r. (What flies on from 40 m keeps the last one: nobody sees where it lies, and a street that nobody has been in is dear to ask for.) */
  function under(p, r) {
    if (!ground || Math.hypot(p.at.x - r.x, p.at.z - r.z) > 40) return;
    const y = ground(p.at.x, p.at.z, p.at.y + .5); if (Number.isFinite(y)) p.floor = y + p.low;
  }
  /** How the street leans under a robot: asked again when it has gone a meter. */
  const slopes = new WeakMap();
  function slope(r) {
    let s = slopes.get(r);
    if (!s || Math.hypot(s.x - r.x, s.z - r.z) > 1) slopes.set(r, s = { x: r.x, z: r.z, lean: leanAt(ground, r.x, r.y, r.z) });
    return s.lean;
  }
  /** The street under a bolt at x, y, z: its height there, and how it leans, which is asked again after 6 m and where the street turns up or down.
   *  (A bolt leaves the arm 1.36 m up and comes to a car at .75 m.) */
  function street(b, x, y, z) {
    const low = ground?.(x, z, y - .25), at = Number.isFinite(low) ? low : y - 1.25; let s = slopes.get(b);
    if (!s || Math.hypot(s.x - x, s.z - z) > 6 || Math.abs(at - s.y - s.lean.vx * (x - s.x) - s.lean.vz * (z - s.z)) > .1) slopes.set(b, s = { x, y: at, z, lean: leanAt(ground, x, at, z) });
    return { y: at, vx: s.lean.vx, vz: s.lean.vz };
  }
  /** The height that sparks bounce on, for a place beside a robot, is that of the street there: `floor` is the street under the robot. */
  const beside = (r, x, z) => { const lean = slope(r); return { floor: r.y + lean.vx * (x - r.x) + lean.vz * (z - r.z), lean }; };
  /** One part is shot off: it flies away on fire, out of a burst at its joint, and the robot stands there without it. */
  function tear(r, part, vx, vz) {
    const wreck = wreckOf(r), [ids, right, height] = LIMBS[part], fx = Math.sin(r.heading), fz = -Math.cos(r.heading), out = part === 'chest' ? 0 : Math.sign(right) * 3.5;
    for (const i of ids) wreck.parts[i] ??= loose(i, r, vx * 2.2 - fz * out, vz * 2.2 + fx * out, 3.5, part === 'head' ? 3.4 : 1.9, .75);
    const x = r.x - fz * right + fx * .1, y = r.y + height - (r.drop ?? 0), z = r.z + fx * right + fz * .1;
    blasts.puff('flash', x, y, z, { life: .08, size: .6, to: .4 });
    for (let i = 0; i < 3; i++) blasts.puff('fire', x, y, z, { vx: (random() - .5) * 3 - fz * out * .4, vy: .6 + random() * 2, vz: (random() - .5) * 3 + fx * out * .4, life: .16 + random() * .16, size: .14, to: .42 + random() * .24 });
    blasts.puff('smoke', x, y, z, { vy: 1, life: .7, size: .12, to: .5, wait: .1 });
    spark(x, y, z, 26, { speed: 7, up: 4, life: .6, ...beside(r, x, z), dir: { x: -fz * out, y: 1, z: fx * out } });
  }
  /** It blows up: gives back which explosion it was (explosions.js), null for a quiet one. */
  function broke(r, vx, vz, quiet = false, things = []) {
    const wreck = wreckOf(r);
    // (what was shot off before lies where it fell; everything else goes now)
    wreck.parts = wreck.parts.map((p, i) => (r.lost && p && Object.assign(p, { old: true })) || loose(i, r, vx, vz, 11, 2.6, .3));
    if (quiet) return null;
    const boom = booms.start(r.x, r.y, r.z), S = boom.size, { x, y, z } = r, lean = wreck.lean = leanAt(ground, x, y, z);
    if (!booms.ready) ray.explode(r); // (the sheets are still on their way)
    // Metal flies: hard and far, glowing, most of it on fire until long after it has come down (`burn`: seconds on the ground).
    // Every third piece that burns drops close by, so that something lies and burns where the robot stood.
    let lit = 0;
    for (const p of wreck.parts) {
      if (p.old) continue; p.old = true;
      const burns = lit < 12 && random() < .8, near = burns && lit++ % 3 === 1, a = random() * Math.PI * 2, out = near ? 1.6 + random() * 2.4 : (6 + random() * 12) * S, own = near ? .2 : .5;
      p.things = things; // (what it can fly against: cars, other robots)
      p.v.x = p.v.x * own + Math.cos(a) * out; p.v.z = p.v.z * own + Math.sin(a) * out; p.v.y = near ? 3 + random() * 2.5 : (4 + random() * 9.5) * Math.sqrt(S); p.hot = 1.25;
      if (burns) { p.burn = 2.2 + random() * 1.2; p.trail = true; }
    }
    // First the flash, and for a moment the street is as bright as the fire.
    blasts.puff('flash', x, y + 2.4, z, { life: .15, size: 13 * S, to: 8 * S });
    blasts.puff('flash', x, y + 1.3, z, { life: .07, size: 4 * S, to: 5 * S });
    for (const far of [13, 8, 5]) blasts.puff('glow', x, y + .05, z, { ...lean, life: .9, size: far * S, to: far * .7 * S });
    blasts.puff('scorch', x, y + .03, z, { ...lean, life: 14, size: 4.6 * S, to: 4.65 * S, wait: .3 });
    // The push of air: a ring over the street, and the dust that it takes along.
    blasts.puff('ring', x, y + .06, z, { ...lean, life: .42, size: 1, to: 17 * S });
    const n = Math.round(15 * S);
    for (let i = 0; i < n; i++) {
      const a = (i + random() * .7) / n * Math.PI * 2, far = (9 + random() * 7) * S;
      blasts.puff('dust', x + Math.cos(a) * 1.1, y + .3 + random() * .25, z + Math.sin(a) * 1.1, { vx: Math.cos(a) * far, vy: .35 + random() * .5 + far * (Math.cos(a) * lean.vx + Math.sin(a) * lean.vz), vz: Math.sin(a) * far, life: 1.3 + random() * .9, size: .5, to: (1.7 + random() * 1.5) * S, wait: .02 });
    }
    // Sparks: some fine and fast, some heavy, that rain down and jump.
    spark(x, y + 1.2, z, Math.round(200 * S), { speed: 17 * S, up: 6, floor: y, lean, life: .75 });
    spark(x, y + 1.2, z, Math.round(110 * S), { speed: 7.5 * S, up: 9, floor: y, lean, life: 1.9, tint: [5, 2, .5] });
    // A second later its battery goes too: a smaller burst out of what is left, and black smoke that climbs out of it.
    for (let i = 0; i < 9; i++) blasts.puff('fire', x + (random() - .5), y + .5, z + (random() - .5), { vx: (random() - .5) * 7, vy: 4 + random() * 6, vz: (random() - .5) * 7, life: .3 + random() * .25, size: .5, to: 2 + random(), wait: .24 + random() * .06 });
    blasts.puff('flash', x, y + 1.2, z, { life: .08, size: 3.4 * S, to: 2.4 * S, wait: .24 });
    for (let i = 0; i < 7; i++) blasts.puff('soot', x + (random() - .5) * .8, y + .8, z + (random() - .5) * .8, { vx: .5, vy: 2.4 + random() * 1.6, life: 3 + random() * 2, size: .9, to: 4.4 + random() * 1.6, wait: .7 + i * .22 });
    return boom;
  }
  /** Scrap for a robot that was nobody: its parts, lying about the place where it will stand. */
  function scrap(r) {
    broke(r, 0, 0, true); const lean = leanAt(ground, r.x, r.y, r.z);
    for (const p of wrecks.find((x) => x.id === r.id).parts) {
      const a = random() * Math.PI * 2, d = .3 + random() * 1.3, dx = Math.cos(a) * d, dz = Math.sin(a) * d; p.floor += lean.vx * dx + lean.vz * dz;
      p.at.set(r.x + dx, p.floor, r.z + dz); p.hot = 0; p.trail = false; p.rest = true;
    }
    spark(r.x, r.y + .2, r.z, 14, { speed: 2, up: 4, tint: RED, floor: r.y, lean: slope(r), life: .8 });
  }
  /** The parts go away, and the fire that lies on the street stays there until it has burned out. */
  function leaveFire(wreck) {
    wreck.parts.forEach((p, i) => { if (!(p?.burn > 0)) return; if (p.down) fires.push({ i, x: p.at.x, y: p.floor, z: p.at.z, burn: p.burn, lean: wreck.lean }); p.burn = 0; });
  }
  /** Cleared away: the parts sink and are gone. */
  function sweep(r) { const w = wrecks.find((x) => x.id === r.id); if (w) { leaveFire(w); w.sink = 0; } }
  /** The parts rise and find their places again within `seconds`. */
  function gather(r, seconds) {
    const wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) return;
    leaveFire(wreck); wreck.back = { t: 0, of: Math.max(.05, seconds) }; wreck.still = false;
    for (const p of wreck.parts) if (p) p.from = { at: p.at.clone(), rot: p.rot.clone() };
  }
  function whole(r) {
    const i = wrecks.findIndex((x) => x.id === r.id);
    if (i >= 0) wrecks.splice(i, 1);
    spark(r.x, r.y + 1.1, r.z, 10, { speed: 2.5, tint: [3, .9, .2], floor: r.y, lean: slope(r), life: .35 });
  }
  /** A shot drawn from a to b: (look: guns.mjs) a tracer round that flies there, over a road at `floor`; else a thin streak. */
  function shot(a, b, { wide = .012, look = null, floor = null } = {}) {
    if (look) return ray.tracer(a, b, look.flight, floor, look.size);
    shots.push({ a: a.clone(), b: b.clone(), t: 0, life: .07, wide, tint: [3.2, 2.1, .9] });
    if (shots.length > BEAMS - 6) shots.splice(0, shots.length - BEAMS + 6);
  }
  function flash(at, dir, size = 1, tint = [4, 2.4, .8]) {
    shots.push({ a: at.clone().addScaledVector(dir, -.03), b: at.clone().add(v.copy(dir).multiplyScalar(.2 * size)), t: 0, life: .05, wide: .075 * size, tint });
    for (let i = 0; i < 5; i++) shots.push({ a: at.clone(), b: at.clone().add(v.copy(dir).multiplyScalar(.13 * size).add(w.set(random() - .5, random() - .5, random() - .5).multiplyScalar(.42 * size))), t: 0, life: .04, wide: .012 * size, tint });
  }
  /** A heavy shot gathers in the mouth of the gun, k 0..1: told each frame. */
  function gathering(at, dir, look, k) {
    v.copy(at).addScaledVector(dir, .05); const r = .012 + .055 * k * (.9 + .2 * random());
    blasts.beam(w.copy(v).addScaledVector(dir, -.01), end.copy(v).addScaledVector(dir, .01), r, look.light[0], look.light[1], look.light[2]);
    for (let i = 0; i < 3; i++) if (random() < k) { w.set(random() - .5, random() - .5, random() - .5).normalize().multiplyScalar(.10 + .2 * k * random()).add(v); blasts.beam(v, w, .006, look.light[0], look.light[1], look.light[2]); }
  }
  /** Where a round lands: sparks that fly back along its way `d` (unit); off metal many. */
  function land(x, y, z, floor, d, metal = true) {
    if (metal) spark(x, y, z, 24, { speed: 5.5, up: 2.1, floor, life: .36, dir: { x: -d.x * 2, y: 1, z: -d.z * 2 } }); else spark(x, y, z, 5, { speed: 2, life: .21, floor });
  }
  /** A robot on fire (r.fire 0..1), each frame: flames head to foot, and embers. `m`: how far off it is. */
  function burn(r, dt, m) {
    ray.burn(r, r.fire, clock + r.id * .61);
    if (random() < dt * 14 * r.fire * (m < 25 ? 1 : .3)) { const x = r.x + (random() - .5) * .4, y = r.y - r.drop + .6 + random(), z = r.z + (random() - .5) * .4; spark(x, y, z, 1, { speed: .8, up: 3, life: .8, ...beside(r, x, z) }); }
  }
  /** A small arc of electricity for this frame alone, from a to b, with kinks: drawn as fine as a spark (a bolt of light is a white bar from 20 m). */
  function arc(a, b) {
    for (let i = 0, x = a.x, y = a.y, z = a.z; i < KINKS && threads < ARCS; i++, threads++) {
      const k = (i + 1) / KINKS, off = i < KINKS - 1 ? .16 : 0, nx = a.x + (b.x - a.x) * k + (random() - .5) * off, ny = a.y + (b.y - a.y) * k + (random() - .5) * off, nz = a.z + (b.z - a.z) * k + (random() - .5) * off;
      thread.set([x, y, z, nx, ny, nz], threads * 6); x = nx; y = ny; z = nz;
    }
  }
  /** A person who changes, each frame, at a joint `at`: sparks jump out of the seams and small arcs run between the plates. */
  function changing(r, at, much) {
    const k = r.t / TUNE.turn, heat = Math.max(0, Math.min(1, (k - .12) * 5)) * Math.max(0, Math.min(1, (.92 - k) * 6));
    if (!heat || random() > much * heat) return;
    spark(at.x, at.y, at.z, 2, { speed: 2.6, up: 1.6, tint: [5, 1.7, .4], life: .5, ...beside(r, at.x, at.z) });
    if (random() < .4) arc(at, w.set(random() - .5, random() - .5, random() - .5).multiplyScalar(.5).add(at));
    if (random() < .12) blasts.puff('sheen', r.x, r.y + .03, r.z, { ...slope(r), life: .16, size: 2.2, to: 1.8 });
    if (random() < .10) blasts.puff('wisp', at.x, at.y, at.z, { vy: .7, life: .9, size: .15, to: .6 });
  }
  /** The body snaps upright. */
  function jerk(r) { spark(r.x, r.y + 1.3, r.z, 34, { speed: 5, up: 3, life: .7, floor: r.y, lean: slope(r) }); blasts.puff('sheen', r.x, r.y + .03, r.z, { ...slope(r), life: .25, size: 3.4, to: 2.6 }); }
  /** A robot's shots, each frame: green fire, slow enough to see and to step away from. `ahead`: s since the last tick. */
  function bolts(list, ahead) {
    for (const b of list) {
      const x = b.x + b.vx * ahead, y = b.y + b.vy * ahead, z = b.z + b.vz * ahead, k = Math.min(.055, b.t);
      const own = Math.abs(Math.sin(b.vx * 12.99 + b.vz * 78.23 + b.vy * 37.7)) * 43.7 % 1;
      blasts.flame(w.set(x - b.vx * k, y - b.vy * k, z - b.vz * k), v.set(x, y, z), THEIRS, own, { green: true });
      if (random() < .3) spark(x, y, z, 1, { speed: .5, up: .4, tint: GREEN, life: .3, floor: y - 1.4 });
      if (random() < .3) blasts.puff('wisp', w.x, w.y, w.z, { vy: .4, life: .6, size: .25, to: .8 });
      if (random() < .3) { const on = street(b, x, y, z); blasts.puff('greensheen', x, on.y + .03, z, { vx: on.vx, vz: on.vz, life: .16, size: 3, to: 2.4 }); }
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
    if (charge > .05) { w.copy(at).addScaledVector(dir, -.02 + .42 * open - .09 * kick); eye(w.x, w.y, w.z, .010 + .017 * charge * (.85 + .15 * random())); blasts.beam(v.copy(w).addScaledVector(dir, -.02), end.copy(w).addScaledVector(dir, .02), .018 + .026 * charge, GREEN[0] * charge, GREEN[1] * charge, GREEN[2] * charge); }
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

  /** Fire on the street at (x, y, z): a flame stands there, small ones leave it, and the street shines. k: how strong, 0..1. */
  function stands(x, y, z, k, i, lean, dt) {
    blasts.flame(w.set(x + .05 * Math.sin(clock * 7 + i), y + (.6 + .1 * Math.sin(clock * 11 + i * 2.1)) * k, z), v.set(x, y + .1 * k, z), .2 * k, i * .137 % 1, { hot: .55 });
    if (random() < dt * 7) blasts.puff('fire', x + (random() - .5) * .2, y + .2 * k, z + (random() - .5) * .2, { vy: 1.2 + random() * .6, life: .3 + random() * .2, size: .2 * k + .06, to: .34 * k + .06 });
    if (random() < dt * 3) blasts.puff('soot', x, y + .35, z, { vx: .25, vy: 1.1, life: 1.7, size: .2, to: 1.1 });
    if (random() < dt * 9) blasts.puff('sheen', x, y - .02, z, { ...lean, life: .3, size: 1.7, to: 1.7 });
  }

  function frame(dt, eyeAt = null) {
    blasts.day = told ?? skyOnSmoke();
    group.visible = Boolean(more || ray.active() || stumps || wrecks.length || fires.length || shots.length || eyeCount || eyes.count || sp.live || arms || blasts.live || booms.active() || sp.life.some((l) => l > 0));
    if (!group.visible) { arms = threads = 0; blasts.frame(dt); return; }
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
          moving = true; p.hot = Math.max(0, p.hot - dt * .55);
          if (p.trail && wreck.t < 1.6) { spark(p.at.x, p.at.y, p.at.z, 1, { speed: .5, up: .2, life: .45, floor: p.floor, lean: wreck.lean }); if (!p.burn && random() < dt * 24 && Math.hypot(p.at.x - wreck.r.x, p.at.z - wreck.r.z) > 3) blasts.puff('soot', p.at.x, p.at.y, p.at.z, { vy: .3, life: .9, size: .16, to: .7 }); }
          p.v.y -= 9.81 * dt; p.at.addScaledVector(p.v, dt);
          if (++p.ask % 6 === 0) under(p, wreck.r); // (ten times a second: a hill comes up to it or goes away from it)
          if (p.things && p.at.y < p.floor + 1.8) for (const c of p.things) { // (it bangs off a car or another robot, with sparks)
            const cx = p.at.x - c.x, cz = p.at.z - c.z, d = Math.hypot(cx, cz), into = p.v.x * cx + p.v.z * cz;
            if (d > c.r || into >= 0 || p.at.y > p.floor + (c.high ?? 1.4)) continue;
            const k = 1.5 * into / (d * d || 1); p.v.x -= cx * k; p.v.z -= cz * k; p.v.y += 1.2;
            spark(p.at.x, p.at.y, p.at.z, 9, { speed: 4.5, up: 2.5, life: .4, floor: p.floor, lean: wreck.lean }); break;
          }
          q.setFromEuler(e.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt)); p.rot.premultiply(q);
          if (p.at.y < p.floor) {
            p.at.y = p.floor; p.down = true;
            if (p.v.y < -2.2 && random() < .5) spark(p.at.x, p.at.y + .02, p.at.z, 3, { speed: 1.6, up: 1.5, life: .25, floor: p.floor, lean: wreck.lean });
            p.v.y = p.v.y < -.7 ? -p.v.y * .42 : 0; p.v.x *= .7; p.v.z *= .7; p.spin.multiplyScalar(.5);
            if (!p.v.y && Math.hypot(p.v.x, p.v.z) < .25) { under(p, wreck.r); p.at.y = p.floor; p.rest = true; }
          }
        }
        if (p.burn > 0 && !back && wreck.sink === null) { // (it burns where it flies, and then where it lies)
          if (p.down) p.burn -= dt; const k = Math.min(1, p.burn), over = p.at.y - p.floor, { x, y, z } = p.at;
          if (p.rest || (p.down && over < .3 && p.v.lengthSq() < 4)) stands(x, y, z, k, i, wreck.lean, dt);
          else { // (a tail of flame behind it, and black smoke all along its way; the street does not cut the flame off)
            const up = Math.max(0, .16 * k - over);
            blasts.flame(w.copy(p.at).addScaledVector(p.v, -.055).setY(y - p.v.y * .055 + up), v.copy(p.at).addScaledVector(p.v, .008).setY(y + p.v.y * .008 + up), .17 * k, i * .137 % 1);
            p.gone = (p.gone ?? 0) + p.v.length() * dt; for (; p.gone > .3; p.gone -= .3) if (Math.hypot(x - wreck.r.x, z - wreck.r.z) > 4.6) blasts.puff('soot', x - p.v.x * .05 + (random() - .5) * .1, y - p.v.y * .05, z - p.v.z * .05, { vx: p.v.x * .1, vy: .4, vz: p.v.z * .1, life: .9 + random() * .8, size: .42, to: 1.2 + random() * .7 });
          }
        }
        o.position.copy(p.at); if (wreck.sink !== null) o.position.y -= wreck.sink * .35;
        o.quaternion.copy(p.rot); o.scale.set(sx, sy, sz); o.updateMatrix();
        const mesh = kind === 'box' ? box : rod, at = kind === 'box' ? nb++ : nr++;
        mesh.setMatrixAt(at, o.matrix); mesh.setColorAt(at, color.setRGB(tone * .55 + p.hot ** 3 * 2.2, tone * .56 + p.hot ** 3 * .45, tone * .58));
      });
      wreck.still = !moving && !back;
    }
    for (let i = wrecks.length - 1; i >= 0; i--) if (wrecks[i].sink > 1.6) wrecks.splice(i, 1);
    for (let i = fires.length - 1; i >= 0; i--) { const f = fires[i]; if ((f.burn -= dt) <= 0) fires.splice(i, 1); else stands(f.x, f.y, f.z, Math.min(1, f.burn), f.i, f.lean, dt); }
    box.count = nb; rod.count = nr;
    for (const mesh of [box, rod]) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    // --- shots
    for (let i = shots.length - 1; i >= 0; i--) if ((shots[i].t += dt) > shots[i].life + dt) shots.splice(i, 1);
    for (const s of shots) {
      const k = Math.max(0, 1 - s.t / (s.life + .02));
      blasts.beam(s.a, s.b, s.wide, s.tint[0] * k, s.tint[1] * k, s.tint[2] * k);
    }
    blasts.frame(dt); ray.frame(dt); booms.frame(dt, eyeAt);
    // --- sparks
    let live = 0;
    for (let k = 0; k < SPARKS; k++) {
      if (sp.life[k] <= 0) continue;
      sp.life[k] -= dt; const j = k * 3;
      if (sp.life[k] <= 0) continue;
      live++; sp.v[j + 1] -= 9.81 * dt;
      sp.at[j] += sp.v[j] * dt; sp.at[j + 1] += sp.v[j + 1] * dt; sp.at[j + 2] += sp.v[j + 2] * dt;
      const under = sp.floor[k] + sp.leanX[k] * sp.at[j] + sp.leanZ[k] * sp.at[j + 2]; // (the street where this one is now)
      if (sp.at[j + 1] < under) { sp.at[j + 1] = under; sp.v[j + 1] *= -.4; sp.v[j] *= .6; sp.v[j + 2] *= .6; }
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
      for (let k = 0; k < threads && n < SPARKS; k++, n++) { from.set(thread.subarray(k * 6, k * 6 + 3), n * 4); from[n * 4 + 3] = .0046; to.set(thread.subarray(k * 6 + 3, k * 6 + 6), n * 3); tint.set(ARC, n * 3); }
      threads = 0;
      return n;
    });
  }
  for (const mesh of [box, rod, eyes, barrels, petals]) mesh.setMatrixAt(0, HIDE);
  return { group, spark, gathering, changing, jerk, burn, broke, tear, stump, scrap, sweep, beam: blasts.beam, gather, whole, shot, land, bolts, arm, flash, beginEyes, eye, frame, fetch: booms.fetch, set day(v) { booms.day = told = v; }, clear() { blasts.clear(); ray.clear(); booms.clear(); wrecks.length = fires.length = shots.length = 0; eyeCount = 0; sp.life.fill(0); },
    /** Something more that this group shows (the battery packs). */
    set more(v) { more = v; },
    info: () => ({ wrecks: wrecks.length, scrap: wrecks.flatMap((x) => x.parts.flatMap((p, i) => (p ? [{ i, x: p.at.x, y: p.at.y, z: p.at.z, down: Boolean(p.down), rest: p.rest, burn: Math.max(0, p.burn ?? 0) }] : []))), fires: fires.map(({ i, x, y, z, burn }) => ({ i, x, y, z, burn })), shots: shots.length, ...ray.info(), booms: booms.live.map((b) => ({ kind: b.kind, huge: b.huge, size: b.size, t: b.t })), boomsReady: booms.ready, sparks: sp.live, eyes: eyes.count }),
    dispose() { group.removeFromParent(); blasts.dispose(); ray.dispose(); booms.dispose(); for (const x of group.children) { if (!x.geometry) continue; x.geometry.dispose(); x.material.dispose(); x.dispose?.(); } } };
}
