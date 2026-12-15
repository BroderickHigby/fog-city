import * as T from 'three';
import { characterFor, CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { Figures, lookFor } from '../park-life/figures.js';
import { createNearBodies, parkPrint } from '../park-life/near-bodies.js';
import { bodyDims, rand, solvePose } from '../park-life/rig.mjs';
import { fanObstacles, fanPose, furnitureBlocksFans, planFans, SIGNS } from './fans.mjs';
import { castFans, nextOutfit } from './fan-cast.mjs';
import { drawFan } from './fan-figure.js';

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

// A fan in one of the cast's outfits: their own (dealt along the street in the same shuffled blocks
// as the city walkers) or one borrowed while their own loads. Height, build and pose stay the fan's.
function member(f, outfit) {
  const role = ['airGuitar', 'raiseRoof', 'robot'].includes(f.action) ? 'dancer' : 'visitor';
  const d = f.d ??= bodyDims({ height: 1.54 + .38 * rand(f.seed, 10), build: 2 * rand(f.seed, 11) - 1 });
  // near-bodies picks its GLB from (seed >>> 3) % length.
  const seed = f.seed + 8 * (outfit - (f.seed >>> 3) % CROWD_FILES.length);
  const m = { kind: 'adult', role, seed, d };
  m.look = lookFor(m, parkPrint(m));
  return m;
}

export function createFans(scene, camera, course, world, junctions, { segments, floor, low }) {
  const fans = planFans(course, segments, fanObstacles(course, world, junctions));
  fans.forEach((f, slot) => { f.slot = slot; });
  const light = low || matchMedia('(pointer: coarse)').matches;
  const budget = light ? 32 : 60, reach = light ? 83 : 132;
  const root = new T.Group();
  root.name = 'Ferry Building to Marina Boulevard fans';
  scene.add(root);
  const figures = new Figures(budget), shadows = new ContactShadows(budget);
  root.add(figures.group, shadows.mesh);
  const bodies = light ? 4 : 10, outfits = CROWD_FILES.length;
  const near = createNearBodies(root, bodies, { shoeContact: true });
  const cards = new Map(), sphere = new T.Sphere(new T.Vector3(), 2.6);
  const frustum = new T.Frustum(), clip = new T.Matrix4();
  const stats = { total: fans.length, budget, bodies, drawn: 0, skinned: 0, borrowed: 0, loaded: 0, signs: 0 };
  const outfitState = (i) => near.state(CROWD_FILES[i]), outfitReady = (i) => outfitState(i) === 'ready';
  let time = 0, frames = 0, loading = 0;

  let lastFurniture, occupied;
  function frame(dt, viewer, active, furniture) {
    root.visible = active;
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
      if (distance > reach || !frustum.intersectsSphere(sphere) || occupied?.(f.x, f.z)) continue;
      f.distance = distance;
      visible.push(f);
    }
    visible.sort((a, b) => a.distance - b.distance);
    if (visible.length > budget) visible.length = budget;
    frames++;
    for (const f of visible) {
      f.own ??= characterFor(f.slot);
      // Out of view since the last frame: back to their own outfit, with no body held.
      if (f.seen !== frames - 1) { f.cast = undefined; f.held = false; }
      f.seen = frames;
    }
    // The outfits load in the background three at a time, the nearest fans' first, as soon as their
    // fans are in view (before: up to ten at once, and only once a fan stood within 25 m). The first
    // ones are then in memory early and are lent out below; the rest follow without piling onto a frame.
    while (loading < 3) {
      const next = nextOutfit(visible, outfitState);
      if (next < 0) break;
      loading++;
      near.warm(CROWD_FILES[next]).finally(() => { loading--; });
    }
    const skinned = castFans(visible, bodies, outfitReady, outfits);
    for (const f of visible) {
      const outfit = skinned.get(f);
      f.held = outfit !== undefined;
      if (f.held) f.cast = outfit;
      f.m = (f.members ??= new Map()).get(f.cast ?? f.own);
      if (!f.m) f.members.set(f.cast ?? f.own, f.m = member(f, f.cast ?? f.own));
      f.pose = fanPose(f, f.m.d, time, viewer);
      f.wx = f.x; f.wz = f.z; f.wh = f.heading;
      f.wy = floor(f.x, f.z, f.y) ?? f.y;
    }
    figures.begin(); shadows.begin(); near.begin();
    for (const card of cards.values()) card.visible = false;
    for (const f of visible) {
      const { m, x, z, heading } = f;
      const joints = solvePose(m.d, f.pose);
      shadows.add(x, f.wy, z, heading, .5, .44);
      if (skinned.has(f)) f.wy += near.draw(f, joints);
      else drawFan(figures, [x, f.wy, z], heading, joints, m.d, m.look);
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
    stats.borrowed = 0;
    for (const [f, outfit] of skinned) if (outfit !== f.own) stats.borrowed++;
    stats.loaded = 0;
    for (let i = 0; i < outfits; i++) if (outfitReady(i)) stats.loaded++;
  }

  return { frame, info: () => ({ ...stats }) };
}
