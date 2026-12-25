// The sign over a door the player can walk through: a small door with an arrow on a dark disc. It hangs over the way in,
// turns to the eye, and goes when the player is at the door or inside.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { meshGroundHeight } from '../../src/sim/world.ts';

const SEEN_M = 110, NEAR_M = 4.5;
let shape = null, paint = null;

function sign() {
  if (shape) return shape;
  const tone = (g, color, z) => {
    const c = new THREE.Color(color), n = g.attributes.position.count, out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(out, i * 3);
    g.translate(0, 0, z); g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  const box = (x, y, w, h) => new THREE.PlaneGeometry(w, h).translate(x, y, 0);
  const arrow = new THREE.ShapeGeometry(new THREE.Shape([[-.36, .07], [-.1, .07], [-.1, .2], [.13, 0], [-.1, -.2], [-.1, -.07], [-.36, -.07]].map((p) => new THREE.Vector2(...p))));
  const gold = '#ffd27a';
  shape = mergeGeometries([
    tone(new THREE.CircleGeometry(.62, 40), '#14202b', 0), tone(new THREE.RingGeometry(.57, .64, 40), gold, .004),
    tone(box(.02, .31, .44, .07), gold, .004), tone(box(.215, 0, .07, .69), gold, .004), tone(box(.02, -.31, .44, .07), gold, .004), tone(box(-.165, .24, .07, .2), gold, .004), tone(box(-.165, -.24, .07, .2), gold, .004),
    tone(arrow, '#ffffff', .008),
  ]);
  paint = new THREE.MeshBasicMaterial({ name: 'walk-in-sign', vertexColors: true, fog: false, toneMapped: false });
  return shape;
}

/** Where the sign of a house hangs. */
export function houseSign(house, world, k = 0) {
  const door = house.doors[k], [x, z] = house.outside(door, house.signOut ?? 1.2), ground = house.ground ?? meshGroundHeight(world, house.at.x, house.at.z);
  return { id: house.id + (k || ''), at: [x, ground + house.plan.floor + door.height + (house.signUp ?? .9), z] };
}

/** `update(eye, inside)` each picture; `within(eye)`: a place that has its own way to tell. */
export function createMarker(scene, { id, at: [x, y, z], within }) {
  const mesh = new THREE.Mesh(sign(), paint);
  mesh.name = 'walk-in-sign ' + id;
  mesh.position.set(x, y, z);
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, update(eye, inside) {
    const dx = eye.x - x, dz = eye.z - z, far = Math.hypot(dx, dz);
    mesh.visible = !inside && far < SEEN_M && far > NEAR_M && !within?.(eye);
    if (!mesh.visible) return;
    mesh.rotation.y = Math.atan2(dx, dz);
    mesh.scale.setScalar(1 + Math.min(1.4, far / 55)); // (still a sign from across the street)
  } };
}
