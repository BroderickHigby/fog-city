// What moves in the Academy: fish in the reef tank, jellyfish light, butterflies over the ramp, the pendulum. Each kind is
// one mesh of copies; nothing moves while the player is not near.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOMES, FLOOR, HIGH, PENDULUM, TANKS } from './plan.mjs';

const flat = (points, tone) => { const g = new THREE.BufferGeometry(), c = new THREE.Color(tone); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(points.flatMap(() => c.toArray()), 3)); return g; };
/** A fish that looks along +x, 1 long. */
const fishShape = () => mergeGeometries([
  flat([[.5, 0, 0], [.1, .24, .05], [-.28, .05, 0], [.5, 0, 0], [-.28, .05, 0], [-.28, -.05, 0], [.5, 0, 0], [-.28, -.05, 0], [.1, -.22, .05]], '#ffffff'),
  flat([[-.24, 0, 0], [-.52, .2, 0], [-.44, 0, 0], [-.24, 0, 0], [-.44, 0, 0], [-.52, -.2, 0], [.18, .2, 0], [-.1, .36, 0], [-.12, .13, 0]], '#cfd6e6'),
  flat([[.36, .07, .03], [.31, .1, .035], [.31, .04, .035], [.36, .07, -.01], [.31, .1, -.01], [.31, .04, -.01]], '#101418'),
]);
/** Two wings, folded by the shader's own copy: each wing is one mesh. */
const wing = (s) => flat([[.02, 0, 0], [.1, 0, s * .1], [-.02, 0, s * .12], [.02, 0, 0], [-.02, 0, s * .12], [-.09, 0, s * .07]], '#ffffff');

export function createLife(night) {
  const group = new THREE.Group(), material = (name) => new THREE.MeshBasicMaterial({ name, vertexColors: true, side: THREE.DoubleSide, fog: false }), at = new THREE.Object3D(), tone = new THREE.Color();
  const FISH = 64, COLORS = ['#ffb020', '#3ea0ff', '#ff6a3d', '#ffe45c', '#7be0d0', '#c58bff'];
  const fish = new THREE.InstancedMesh(fishShape(), material('academy-fish'), FISH), swim = [];
  for (let k = 0; k < FISH; k++) { const school = k < 36, lane = k * .618 % 1; swim.push({ size: school ? .2 : .34 + lane * .4, speed: (school ? .9 : .35 + lane * .5) / 14, phase: school ? .1 + (k % 12) * .012 + Math.floor(k / 12) * .3 : k * .37, y: school ? 2.4 + Math.floor(k / 12) * .75 + (k * 7 % 5) * .1 : 1.4 + (k * .37 % 1) * 3, v: TANKS + .6 + (k * .53 % 1) * 1.9 }); fish.setColorAt(k, tone.set(COLORS[school ? Math.floor(k / 12) : k % 6])); }
  const BUTTERFLIES = 26, wings = [-1, 1].map((s) => new THREE.InstancedMesh(wing(s), material('academy-butterflies'), BUTTERFLIES));
  for (let k = 0; k < BUTTERFLIES; k++) for (const w of wings) w.setColorAt(k, tone.set(['#3aa0ff', '#ff9430', '#ffe05a', '#f2f2f2'][k % 4]));
  const bob = new THREE.Group(), hang = HIGH - .1, long = hang - FLOOR - .42;
  const brass = new THREE.MeshBasicMaterial({ name: 'academy-pendulum', vertexColors: true, fog: false });
  { const sphere = new THREE.SphereGeometry(.3, 22, 16), p = sphere.attributes.position, c = []; for (let i = 0; i < p.count; i++) { const l = .4 + .5 * Math.max(0, (p.getY(i) + p.getX(i) * .5) / .33) + .1; c.push(.83 * l, .63 * l, .29 * l); } sphere.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); sphere.translate(0, -long, 0);
    const wire = new THREE.CylinderGeometry(.012, .012, long, 5).translate(0, -long / 2, 0); wire.setAttribute('color', new THREE.Float32BufferAttribute(new Array(wire.attributes.position.count * 3).fill(.35), 3)); bob.add(new THREE.Mesh(mergeGeometries([sphere, wire]), brass)); }
  bob.position.set(PENDULUM.at[0], hang, PENDULUM.at[1]);
  for (const m of [fish, ...wings]) m.frustumCulled = false;
  group.add(fish, ...wings, bob);
  const [cu, cv] = DOMES.rainforest.at;
  return { group, update([u, v], seconds) {
    const sea = v > 10 && Math.abs(u) < 60; fish.visible = sea;
    if (sea) { for (let k = 0; k < FISH; k++) { const { size, speed, phase, y, v: z } = swim[k], t = (seconds * speed + phase) % 2, there = t < 1, s = there ? t : 2 - t, wag = Math.sin(seconds * 9 + k) * .16;
      at.position.set(-14.3 + 28.6 * s, y + Math.sin(seconds * .6 + k) * .12, z); at.rotation.set(0, (there ? 0 : Math.PI) + wag, 0); at.scale.setScalar(size * 1.5); at.updateMatrix(); fish.setMatrixAt(k, at.matrix); } fish.instanceMatrix.needsUpdate = true; }
    const forest = Math.hypot(u - cu, v - cv) < 30; for (const w of wings) w.visible = forest;
    if (forest) { for (let k = 0; k < BUTTERFLIES; k++) { const a = seconds * (.1 + (k % 5) * .03) * (k % 2 ? 1 : -1) + k * 2.4, r = 3 + (k * .618 % 1) * 5.6 + Math.sin(seconds * .7 + k) * .5, y = 1.6 + (k * .37 % 1) * 10 + Math.sin(seconds * 1.3 + k * 2) * .4, flap = Math.sin(seconds * 15 + k * 1.7) * .95;
      for (const [i, w] of wings.entries()) { at.position.set(cu + r * Math.cos(a), y, cv + r * Math.sin(a)); at.rotation.set(0, -a + (k % 2 ? -1 : 1) * Math.PI / 2, 0); at.rotateX((i ? -1 : 1) * flap); at.scale.setScalar(1.5); at.updateMatrix(); w.setMatrixAt(k, at.matrix); } } for (const w of wings) w.instanceMatrix.needsUpdate = true; }
    const swing = Math.sin(seconds * 2 * Math.PI / 6.3) * .235; bob.rotation.set(Math.sin(.5) * swing, 0, Math.cos(.5) * swing);
    const l = 1 - night.value * .45; for (const m of [wings[0].material, wings[1].material, brass]) m.color.setScalar(l);
  } };
}
