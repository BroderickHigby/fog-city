// What moves in the Palace's hall: the machines, the planets, the plane's propeller, and the arm of the fair's model that
// lifts a little house. A machine runs faster while somebody stands by it. Nothing moves while the player is not near.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR, MODEL, ORRERY, PLANE, THINGS, on } from './plan.mjs';
import { track } from './shape.mjs';

const RAD = Math.PI / 180, TAU = 2 * Math.PI, ARCS = 3, PIECES = 9, WAVES = 15, BALLS = 18, tone = new THREE.Color();
const thing = (kind) => THINGS.find((t) => t.kind === kind);
/** A thing's own frame: x along the curve, z out from its middle, y from the floor. */
const frame = ([u, v], deg, y = FLOOR) => new THREE.Matrix4().makeRotationY(deg * RAD).setPosition(u, y, v);
export const PLANETS = [[.8, .16, '#b9a58a'], [1.3, .24, '#e8c27a'], [1.95, .27, '#4f9ad0'], [2.6, .2, '#d0603a'], [3.5, .5, '#d9a877'], [4.4, .42, '#e8d3a0'], [5.1, .33, '#8fd0d8'], [5.8, .32, '#4a6fd0']];
export const GEARS = [{ at: [-3, 2.4], r: 2, teeth: 20 }, { at: [.52, 4.3], r: 2, teeth: 20 }, { at: [3.095, 2.4], r: 1.2, teeth: 12 }];
/** Length of a pendulum that swings `n` times a minute, by the true law. */
export const hang = (k) => 9.81 * (60 / (18 + k) / TAU) ** 2;

const tinted = (g, color, light = (n) => .72 + .28 * Math.max(0, n.y) + .1 * n.z) => {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.normal, c = [], q = new THREE.Vector3(); tone.set(color);
  for (let i = 0; i < n.count; i++) { const l = light(q.fromBufferAttribute(n, i)); c.push(tone.r * l, tone.g * l, tone.b * l); }
  flat.deleteAttribute('uv'); flat.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return flat;
};
function gear(r, teeth, color) {
  const shape = new THREE.Shape(), step = TAU / teeth, deep = .17;
  for (let k = 0; k < teeth; k++) for (const [t, q] of [[0, r - deep], [.22, r - deep], [.32, r + deep * .8], [.68, r + deep * .8], [.78, r - deep]]) shape[k || t ? 'lineTo' : 'moveTo'](q * Math.cos((k + t) * step), q * Math.sin((k + t) * step));
  for (let k = 0; k < 5; k++) { const hole = new THREE.Path(), a = (k / 5) * TAU; hole.absarc(r * .52 * Math.cos(a), r * .52 * Math.sin(a), r * .2, 0, TAU, true); shape.holes.push(hole); }
  return mergeGeometries([tinted(new THREE.ExtrudeGeometry(shape, { depth: .22, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -.11), color), tinted(new THREE.CylinderGeometry(r * .14, r * .14, .5, 12).rotateX(Math.PI / 2), '#2e3335')]);
}
/** The turning picture: arms that seem to run to the middle for ever. */
function spiral() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; const c = canvas.getContext('2d'); c.translate(256, 256);
  for (let arm = 0; arm < 12; arm++) { c.fillStyle = ['#16181c', '#f4efe2', '#d8483a', '#f4efe2', '#16181c', '#f0c040'][arm % 6]; c.beginPath(); const line = (a0, back) => { for (let k = 0; k <= 60; k++) { const t = (back ? 60 - k : k) / 60, r = 262 * t, a = a0 + 3.4 * t ** .6; c.lineTo(r * Math.cos(a), r * Math.sin(a)); } }; line((arm / 12) * TAU); line(((arm + 1) / 12) * TAU, true); c.fill(); }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; return map;
}

export function createLife(night) {
  const group = new THREE.Group(), at = new THREE.Object3D(), m = new THREE.Matrix4(), spot = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(), dir = new THREE.Vector3();
  const colored = (name, more) => new THREE.MeshBasicMaterial({ name: 'palace-' + name, vertexColors: true, fog: false, ...more });
  const lit = [], add = (mesh, name) => { mesh.name = 'palace-' + name; mesh.frustumCulled = false; group.add(mesh); return mesh; };
  const machine = colored('machines'); lit.push(machine);
  const waves = thing('waves'), tower = thing('tower'), gears = thing('gears'), wheel = thing('wheel'), storm = thing('storm'), sparks = thing('sparks');
  const frames = Object.fromEntries([waves, tower, gears, wheel, storm, sparks].map((t) => [t.kind, frame(t.at, t.deg)]));
  const balls = add(new THREE.InstancedMesh(tinted(new THREE.SphereGeometry(1, 16, 12), '#ffffff', (n) => .5 + .5 * Math.max(0, .75 * n.y + .4 * n.x + .3 * n.z) + (n.y > .82 ? .4 : 0)), machine, WAVES + BALLS + PLANETS.length + 1), 'balls');
  const rods = add(new THREE.InstancedMesh(tinted(new THREE.CylinderGeometry(1, 1, 1, 5), '#8a7a58'), machine, 2 * WAVES + PLANETS.length), 'rods');
  for (let k = 0; k < WAVES; k++) balls.setColorAt(k, tone.setHSL(k / WAVES, .8, .52)); for (let k = 0; k < BALLS; k++) balls.setColorAt(WAVES + k, tone.set(['#e8eef2', '#f0c040', '#4fb0e0'][k % 3])); PLANETS.forEach(([, , c], k) => balls.setColorAt(WAVES + BALLS + k, tone.set(c))); balls.setColorAt(WAVES + BALLS + PLANETS.length, tone.set('#ffc93a').multiplyScalar(1.6));
  const big = gear(2, 20, '#c98a3a'), cogs = GEARS.map(({ r, teeth }, k) => add(new THREE.Mesh(k < 2 ? big : gear(r, teeth, '#4f8fa8'), machine), 'gear-' + k));
  const dizzy = new THREE.MeshBasicMaterial({ name: 'palace-wheel', map: spiral(), side: THREE.DoubleSide, fog: false }), disc = add(new THREE.Mesh(new THREE.CircleGeometry(2.3, 48), dizzy), 'wheel'); lit.push(dizzy);
  const mist = (() => { const p = [], c = [], N = 40; for (let arm = 0; arm < 6; arm++) for (let k = 0; k < N; k++) { const s = (t, w) => { const a = (arm / 6) * TAU + t * 7 + w, r = .16 + .95 * t ** 1.6; return [r * Math.cos(a), .45 + 6.1 * t, r * Math.sin(a)]; }, w = .55; for (const [t, o] of [[k, 0], [k + 1, 0], [k + 1, w], [k, 0], [k + 1, w], [k, w]]) { p.push(...s(t / N, o)); const l = (o ? .35 : 1) * (.45 + .55 * Math.sin((t / N) * Math.PI)); c.push(l, l, l); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return add(new THREE.Mesh(g, colored('storm', { transparent: true, opacity: .34, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })), 'storm'); })();
  const bolt = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARCS * PIECES * 2 * 18), 3)); const mesh = add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name: 'palace-sparks', color: new THREE.Color(1.6, 1.8, 2.6), side: THREE.DoubleSide, fog: false })), 'sparks'); mesh.applyMatrix4(frames.sparks); strike(g.attributes.position); return mesh; })();
  mist.applyMatrix4(frames.storm); disc.applyMatrix4(frames.wheel); disc.translateY(2.75); disc.translateZ(-.05);
  const moving = colored('fair'); lit.push(moving);
  const propeller = add(new THREE.Mesh(mergeGeometries([0, 1].map((k) => tinted(new THREE.BoxGeometry(.16, 1.15, .05).translate(0, .6, 0).rotateZ(k * Math.PI), '#7a4f2a'))), moving), 'propeller');
  propeller.applyMatrix4(new THREE.Matrix4().makeRotationY(-.6).setPosition(PLANE.at[0], PLANE.y, PLANE.at[1])); propeller.translateY(.35); propeller.translateZ(-1); const still = propeller.quaternion.clone(), Z = new THREE.Vector3(0, 0, 1);
  const arm = add(new THREE.Mesh(mergeGeometries([tinted(new THREE.BoxGeometry(2.3, .07, .07).translate(1.05, 0, 0), '#d0503a'), tinted(new THREE.CylinderGeometry(.17, .17, .34, 14).rotateX(Math.PI / 2).translate(2.25, 0, 0), '#f4efe2'), tinted(new THREE.BoxGeometry(.24, .2, .2).translate(-.2, 0, 0), '#4d5a5c')]), moving), 'arm');
  arm.applyMatrix4(frame(on(MODEL.r, MODEL.deg), MODEL.deg)); arm.translateX(-8.2); arm.translateY(MODEL.top + .32); arm.translateZ(-3.2); const low = arm.quaternion.clone();
  const start = GEARS.map((_, k) => phase(k)), run = { gears: 0, wheel: 0, tower: 0, storm: 0 }; let last = null, flash = 0;
  const place = (mesh, i, home, x, y, z, s) => { spot.set(x, y, z); if (home) spot.applyMatrix4(home); at.position.copy(spot); at.quaternion.identity(); at.scale.setScalar(s); at.updateMatrix(); mesh.setMatrixAt(i, at.matrix); };
  const rod = (i, home, a, b, thick) => { spot.set(...a); one.set(...b); if (home) { spot.applyMatrix4(home); one.applyMatrix4(home); } dir.subVectors(one, spot); const l = dir.length(); at.position.copy(spot).addScaledVector(dir, .5); at.quaternion.copy(q.setFromUnitVectors(up, dir.divideScalar(l))); at.scale.set(thick, l, thick); at.updateMatrix(); rods.setMatrixAt(i, at.matrix); };
  return { group, update([u, v], seconds) {
    const dt = last === null ? 0 : Math.min(.1, Math.max(0, seconds - last)); last = seconds;
    const by = (t) => 1 + 2.2 * Math.max(0, 1 - Math.max(0, Math.hypot(u - t.at[0], v - t.at[1]) - 3) / 5);
    run.gears += dt * .35 * by(gears); run.wheel += dt * .9 * by(wheel); run.tower += dt * .045 * by(tower); run.storm += dt * 2.2 * by(storm);
    for (let k = 0; k < WAVES; k++) { const x = -3.6 + k * (7.2 / (WAVES - 1)), l = hang(k), a = .27 * Math.cos((seconds * TAU * (18 + k)) / 60), y = 3.5 - l * Math.cos(a), z = l * Math.sin(a); place(balls, k, frames.waves, x, y, z, .15); for (const s of [0, 1]) rod(2 * k + s, frames.waves, [x + (s ? .07 : -.07), 3.5, 0], [x, y, z], .008); }
    for (let k = 0; k < BALLS; k++) { const t = (run.tower + k / BALLS) % 1; if (t < .9) { const [x, y, z] = track((t / .9) ** .92); place(balls, WAVES + k, frames.tower, x, y + .12, z, .13); } else { const s = (t - .9) / .1; place(balls, WAVES + k, frames.tower, 0, .7 + 7.1 * s, 0, .13); } }
    const [ou, ov] = ORRERY.at; place(balls, WAVES + BALLS + PLANETS.length, null, ou, ORRERY.y, ov, .55);
    PLANETS.forEach(([r, size], k) => { const a = (seconds * .5) / r ** 1.1 + k * 2.2, x = ou + r * Math.cos(a), z = ov + r * Math.sin(a), y = ORRERY.y + (k % 2 ? -.3 : .1); place(balls, WAVES + BALLS + k, null, x, y, z, size); rod(2 * WAVES + k, null, [ou, y + .02, ov], [x, y + .02, z], .018); });
    balls.instanceMatrix.needsUpdate = rods.instanceMatrix.needsUpdate = true;
    GEARS.forEach(({ at: [x, y], teeth }, k) => { m.makeRotationZ((run.gears * 20 * (k === 1 ? -1 : 1)) / teeth + start[k]).setPosition(x, y, 0).premultiply(frames.gears); m.decompose(cogs[k].position, cogs[k].quaternion, cogs[k].scale); });
    disc.quaternion.setFromRotationMatrix(frames.wheel).multiply(q.setFromAxisAngle(Z, -run.wheel));
    mist.quaternion.setFromRotationMatrix(frames.storm).multiply(q.setFromAxisAngle(up, run.storm));
    propeller.quaternion.copy(still).multiply(q.setFromAxisAngle(Z, seconds * 9)); arm.quaternion.copy(low).multiply(q.setFromAxisAngle(Z, .12 + .6 * (1 - Math.cos(seconds * .25))));
    if (seconds > flash) { flash = seconds + .07; bolt.visible = Math.sin(seconds * 1.7) > -.55 || by(sparks) > 1.5; if (bolt.visible) strike(bolt.geometry.attributes.position); }
    for (const material of lit) material.color.setScalar(1.05 - night.value * .35);
  } };
  /** So that the teeth of one gear stand in the gaps of the next. */
  function phase(k) {
    if (!k) return 0;
    const a = GEARS[k - 1], b = GEARS[k], t = Math.atan2(b.at[1] - a.at[1], b.at[0] - a.at[0]), before = phase(k - 1), step = TAU / a.teeth;
    const f = (((t - before) / step) % 1 + 1) % 1; // (the place in the tooth of `a` that looks at `b`; `b` turns the other way)
    return t + Math.PI + (f - .5) * (TAU / b.teeth);
  }
  function strike(points) {
    let i = 0; for (let k = 0; k < ARCS; k++) { let a = [-.6, 3.65, 0]; for (let j = 1; j <= PIECES; j++) { const t = j / PIECES, w = Math.sin(t * Math.PI), b = [-.6 + 1.2 * t, 3.65 + w * (.2 + .5 * k) + (Math.random() - .5) * .34 * w, (Math.random() - .5) * .34 * w], h = .022; for (const s of [[0, h, 0], [0, 0, h]]) for (const [p, e] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) points.setXYZ(i++, p[0] + s[0] * e, p[1] + s[1] * e, p[2] + s[2] * e); a = b; } }
    points.needsUpdate = true;
  }
}
