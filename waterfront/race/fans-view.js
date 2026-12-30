import * as T from 'three';
import { characterFor, CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { Figures } from '../park-life/figures.js';
import { AHEAD_M, createNearBodies, lookLike } from '../park-life/near-bodies.js';
import { bodyDims, rand, solvePose } from '../park-life/rig.mjs';
import { jointsOf, pointsOf } from '../park-life/tumbled.mjs';
import { upright } from '../promenade/tumble.mjs';
import { fanObstacles, fanPose, furnitureBlocksFans, planFans, SIGNS } from './fans.mjs';

const PAPER = ['#ffe065', '#fc9882', '#80e2d1', '#fff1d7'];

// One card per slogan. The slogans repeat only hundreds of metres apart.
function makeCard(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER[SIGNS.indexOf(text) % PAPER.length];
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = ctx.strokeStyle = '#191c2c';
  ctx.lineWidth = 7;
  ctx.strokeRect(12, 12, 488, 232);
  ctx.textAlign = 'center';
  ctx.font = '900 98px sans-serif';
  text.split('\n').forEach((line, i) => ctx.fillText(line, 256, 111 + 106 * i, 451));
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  // A plain cardboard back keeps the message from reading backwards.
  const paper = new T.PlaneGeometry(1.06, .53).translate(0, .21, 0);
  const card = new T.Mesh(paper, new T.MeshLambertMaterial({ map: texture }));
  card.add(new T.Mesh(paper, new T.MeshLambertMaterial({ side: T.BackSide, color: '#b89564' })));
  card.name = 'race fan ' + text.replace('\n', ' ');
  return card;
}

// The lower edge follows both wrists, including the tilt when one arm dips.
function holdCard(card, e, { wrL: l, wrR: r }) {
  const x = (l[0] + r[0]) / 2, z = (l[2] + r[2]) / 2 - .043;
  const c = Math.cos(e.wh), s = Math.sin(e.wh);
  card.position.set(e.wx + c * x - s * z, e.wy + (l[1] + r[1]) / 2, e.wz + s * x + c * z);
  const dx = r[0] - l[0], dz = r[2] - l[2];
  card.rotation.set(0, Math.PI - e.wh - Math.atan2(dz, dx), Math.atan2(l[1] - r[1], Math.hypot(dx, dz)), 'YXZ');
  card.visible = true;
}

function member(f, light) {
  const role = ['airGuitar', 'raiseRoof', 'robot'].includes(f.action) ? 'dancer' : 'visitor';
  const d = bodyDims({ height: 1.54 + .38 * rand(f.seed, 10), build: 2 * rand(f.seed, 11) - 1 });
  // Deal the skinned cast along the street in the same shuffled blocks as
  // the city walkers. near-bodies picks its GLB from (seed >>> 3) % length.
  const seed = f.seed + 8 * (characterFor(f.slot) - (f.seed >>> 3) % CROWD_FILES.length);
  const m = { kind: 'adult', role, seed, d };
  m.look = lookLike(m, light);
  return m;
}

export function createFans(scene, camera, course, world, junctions, { segments, floor, low }) {
  const fans = planFans(course, segments, fanObstacles(course, world, junctions));
  fans.forEach((f, slot) => { f.slot = slot; });
  const light = low || matchMedia('(pointer: coarse)').matches;
  const budget = light ? 32 : 60, reach = light ? 83 : 132;
  const root = new T.Group();
  root.name = course.name + ' fans';
  scene.add(root);
  const figures = new Figures(budget), shadows = new ContactShadows(budget);
  root.add(figures.group, shadows.mesh);
  const near = createNearBodies(root, light ? 4 : 14, { shoeContact: true });
  const cards = new Map(), sphere = new T.Sphere(new T.Vector3(), 2.6);
  const frustum = new T.Frustum(), clip = new T.Matrix4();
  const stats = { total: fans.length, budget, drawn: 0, skinned: 0, signs: 0 };
  let time = 0, cheering = [];

  let lastFurniture, occupied;
  function frame(dt, viewer, active, furniture) {
    root.visible = active;
    cheering = [];
    stats.drawn = stats.skinned = stats.signs = 0;
    if (!active) {
      // Release pooled skeletons after the finish as well as during the drive.
      near.begin(); near.end(dt);
      return;
    }
    time += dt;
    // The layer replaces its items array only when it replans the live strips.
    if (furniture !== lastFurniture) {
      lastFurniture = furniture;
      occupied = furniture && furnitureBlocksFans(furniture);
    }
    const eye = camera.position, visible = [];
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const f of fans) {
      if (Math.abs(f.x - eye.x) > reach || Math.abs(f.z - eye.z) > reach) continue;
      sphere.center.set(f.x, f.y + 1.25, f.z);
      const distance = sphere.center.distanceTo(eye);
      if (f.person?.fall && distance < reach) { f.distance = f.dist = distance; visible.push(f); continue; }
      if (distance > reach || !frustum.intersectsSphere(sphere) || occupied?.(f.x, f.z)) continue;
      f.distance = f.dist = distance;
      visible.push(f);
    }
    visible.sort((a, b) => a.distance - b.distance);
    if (visible.length > budget) visible.length = budget;
    for (const f of visible) {
      f.m ??= member(f, light);
      // The player's car: a fan steps aside, leaps or tumbles (promenade/tumble.mjs).
      const w = f.person ??= { id: 9e6 + f.slot, type: 'walker', knockable: true, v: 0, x: f.x, z: f.z, heading: f.heading, pointsNow: () => f.joints && pointsOf(f.joints, f.m.d, { x: f.wx, y: f.wy, z: f.wz, heading: f.wh }) };
      if (!w.fall) { w.x = f.x; w.z = f.z; w.heading = f.heading; }
      f.wx = w.x; f.wz = w.z; f.wh = w.heading;
      f.wy = floor(w.x, w.z, f.y) ?? f.y;
      if (!w.fall) w.y = f.wy;
      f.body = w.fall ? w.fall.points ?? upright(w, f.wy) : null;
      f.pose = f.body ? { ground: true } : fanPose(f, f.m.d, time, viewer);
      cheering.push(w);
    }
    figures.begin(); shadows.begin(); near.begin();
    if (!light) near.ahead(visible.filter(f => f.distance < AHEAD_M));
    const skinned = near.choose(visible.filter(f => f.distance < (light ? 25 : 32)));
    for (const card of cards.values()) card.visible = false;
    for (const f of visible) {
      const { m, wx: x, wz: z, wh: heading } = f;
      const joints = f.joints = f.body ? jointsOf(f.body, m.d, { x, y: f.wy, z, heading }) : solvePose(m.d, f.pose);
      shadows.add(x, f.wy, z, heading, .5, .44);
      const y = f.wy, isNear = skinned.has(f);
      if (isNear) f.wy += near.draw(f, joints);
      if (!isNear || near.coming(m)) figures.person([x, y, z], heading, joints, m.d, m.look);
      if (!f.sign) continue;
      if (!cards.has(f.sign)) {
        const card = makeCard(f.sign);
        root.add(card); cards.set(f.sign, card);
      }
      holdCard(cards.get(f.sign), f, joints);
      stats.signs++;
    }
    figures.end(); shadows.end(); near.end(dt);
    stats.drawn = visible.length;
    stats.skinned = skinned.size;
  }

  return { frame,
    /** The fans as drawn in the last frame, for promenade/tumble.mjs. */
    people: () => cheering, info: () => ({ ...stats }) };
}
