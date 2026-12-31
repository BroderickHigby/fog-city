// What stands on the block besides the planting and the houses: the game's own tree, palm and street-lamp models
// (public/models/vegetation, public/models/street), the signs (DO NOT ENTER at the Leavenworth mouth, the 5 mph
// limit at the top), and the visitors: people taking the photograph at the top and at the bottom, and on the stairs.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { usedAt } from '../load-time/used-at.mjs';
import { Figures } from '../park-life/figures.js';
import { alive, bodiesHere, createPhones, crowdMember, livingCrowd, photoArms, thereAndBack } from '../park-life/near-crowd.js';
import { stand, walk } from '../park-life/moves.mjs';
import { setLamps } from './materials.js';
import { hash } from './mesher.js';
import { fromUV, headingOf, ROAD_LIFT, bedSpan, bedLift, STAIR_NORTH, STAIR_SOUTH, BLOCK_U0, BLOCK_U1, HYDE_KERB_U, LEAVENWORTH_KERB_U, northEdge, southEdge } from './site.mjs';

/** Trees: [model, u, v, height m, on a bed's planted ground]. Clipped standards up the north side, as in the photographs. */
export const TREES = Object.freeze([
  ...[[14.5, 8.7], [33, 8.6], [40, 8.6], [72.5, 8.7], [91, 8.6], [98.5, 8.6], [119.5, 8.7], [126.5, 8.5]].map(([u, v], i) => ['broadleaf-round', u, v, 4.6 + (i % 3) * 0.5, true]),
  ...[[21.5, -4.3], [50, -4.5], [80.5, -4.4], [110, -4.3]].map(([u, v], i) => ['broadleaf-young', u, v, 4.4 + (i % 2) * 0.6, true]),
  ['conifer-cypress', 126, 17, 17, false], ['conifer-cypress', 131.5, 20, 19, false], ['conifer-cypress', 121.5, 22.5, 15, false], ['conifer-pine', 132.8, 14.2, 13, false],
  ['broadleaf-spreading', 34.6, 17, 9, false], ['broadleaf-upright', 33.5, 24, 10, false],
  ['palm-feather-a', 57.6, -27.5, 15, false],
]);
/** Lamps: [u, v, the side the arm reaches to (+1 north)]. Cobra heads on tall poles, in the beds by the stairs. */
export const LAMP_SITES = Object.freeze([[17.5, 9.75, -1], [47.5, -5.35, 1], [76.5, 9.75, -1], [104.5, -5.35, 1], [131, 9.75, -1]]);

/** Signs: [u, v, the way it faces along the street (+1 downhill), kind]. */
export const SIGN_SITES = Object.freeze([
  [BLOCK_U1 + 1.3, northEdge(BLOCK_U1 + 1.3) + 0.7, 1, 'no entry'], [BLOCK_U1 + 1.3, southEdge(BLOCK_U1 + 1.3) - 0.7, 1, 'no entry'],
  [BLOCK_U0 + 0.6, southEdge(BLOCK_U0 + 0.6) - 0.8, -1, 'limit'], [HYDE_KERB_U + 1.2, northEdge(HYDE_KERB_U + 1.2) + 0.6, -1, 'bends'],
]);

function place(root, ground, list, { shadows }) {
  const loader = new GLTFLoader();
  const byModel = new Map();
  for (const t of list) { if (!byModel.has(t[0])) byModel.set(t[0], []); byModel.get(t[0]).push(t); }
  const state = { loaded: 0, failed: 0 };
  for (const [name, sites] of byModel) {
    const levels = [['_lod1', 0], ['_lod2', 48]];
    const lods = sites.map(([, u, v, h, onBed]) => {
      const [x, z] = fromUV(u, v), lift = onBed && bedSpan(v > 2 ? 1 : -1, u) ? bedLift(v > 2 ? 1 : -1, u, v) : 0;
      const lod = new T.LOD(); lod.name = 'lombard:tree ' + name;
      lod.position.set(x, ground(x, z) + ROAD_LIFT + lift - 0.1, z);
      lod.rotation.y = hash(u, v) * Math.PI * 2;
      lod.userData.h = h;
      root.add(lod);
      return lod;
    });
    levels.forEach(([suffix, distance]) => {
      usedAt(['models/vegetation/' + name + suffix + '.glb'], lods.map((lod) => [lod.position.x, lod.position.z]), distance ? {} : { reach: levels[1][1], light: true });
      loader.load(CITY_ASSET_ROOT + 'models/vegetation/' + name + suffix + '.glb', (gltf) => {
        const box = new T.Box3().setFromObject(gltf.scene), size = box.getSize(new T.Vector3());
        // only the near level casts a shadow
        gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = shadows && distance === 0; o.receiveShadow = true; } });
        for (const lod of lods) {
          const copy = gltf.scene.clone(true), k = lod.userData.h / Math.max(1, size.y);
          copy.scale.setScalar(k); copy.position.y = -box.min.y * k;
          lod.addLevel(copy, distance);
        }
        state.loaded++;
      }, undefined, () => { state.failed++; });
    });
  }
  return state;
}

function lamps(root, ground, { shadows }) {
  const loader = new GLTFLoader(), heads = [];
  const sites = LAMP_SITES.map(([u, v, reach]) => {
    const [x, z] = fromUV(u, v), y = ground(x, z) + ROAD_LIFT + 0.2;
    const [hx, hz] = fromUV(u, v + reach * 2.3);
    heads.push([hx, y + 8.6, hz]);
    return { x, y, z, heading: headingOf(0, reach) };
  });
  setLamps(heads);
  const state = { loaded: 0 };
  // (its place is not told, load-time/used-at.mjs: this light mast lamp stands on every street)
  loader.load(CITY_ASSET_ROOT + 'models/street/lamp-cobra_lod1.glb', (gltf) => {
    const box = new T.Box3().setFromObject(gltf.scene), size = box.getSize(new T.Vector3());
    // the arm of the model runs along its longest horizontal side; find which way the head is from the foot
    let lens = null; gltf.scene.traverse((o) => { if (o.isMesh && /light|lens/i.test(o.material?.name ?? '' + o.name)) lens = o; if (o.isMesh) { o.castShadow = false; } });
    const headAt = lens ? new T.Box3().setFromObject(lens).getCenter(new T.Vector3()) : new T.Vector3(0, size.y, -1);
    const armYaw = Math.atan2(headAt.x, -headAt.z);   // compass bearing of the arm in the model
    sites.forEach((s, i) => {
      const copy = gltf.scene.clone(true), k = 9.2 / Math.max(1, size.y);
      copy.scale.setScalar(k); copy.position.set(s.x, s.y - box.min.y * k, s.z);
      copy.rotation.y = -(s.heading - armYaw);
      copy.name = 'lombard:lamp';
      root.add(copy);
      heads[i][1] = s.y + (headAt.y - box.min.y) * k;
    });
    setLamps(heads);
    state.loaded = 1;
  });
  return state;
}

function signTexture(draw, w = 256, h = 256) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new T.CanvasTexture(canvas); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** DO NOT ENTER on both sides of the Leavenworth mouth (the street is one way, downhill), and at the top the 5 mph limit and the bends ahead. */
function signs(root, ground) {
  if (typeof document === 'undefined') return 0;
  const doNotEnter = signTexture((g, w, h) => {
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c1121c'; g.beginPath(); g.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f7f7f4'; g.fillRect(w * 0.16, h * 0.44, w * 0.68, h * 0.13);
    g.font = '700 30px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.fillText('DO NOT', w / 2, h * 0.36); g.fillText('ENTER', w / 2, h * 0.73);
  });
  const limit = signTexture((g, w, h) => {
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = '700 44px Helvetica, Arial, sans-serif'; g.fillText('SPEED', w / 2, 78); g.fillText('LIMIT', w / 2, 128);
    g.font = '700 150px Helvetica, Arial, sans-serif'; g.fillText('5', w / 2, 270);
  }, 256, 320);
  // the yellow diamond of a road with many bends: what tells a driver on Hyde that the way in is here
  const bends = signTexture((g, w, h) => {
    g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.beginPath(); g.roundRect(-w * 0.345, -h * 0.345, w * 0.69, h * 0.69, 16);
    g.fillStyle = '#f7b500'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 7; g.beginPath(); g.roundRect(-w * 0.32, -h * 0.32, w * 0.64, h * 0.64, 12); g.stroke(); g.rotate(-Math.PI / 4);
    g.lineWidth = 17; g.lineJoin = 'round'; g.beginPath(); g.moveTo(-18, 84); g.lineTo(-18, 58); g.bezierCurveTo(-18, 34, 24, 36, 24, 10); g.bezierCurveTo(24, -14, -18, -8, -18, -34); g.lineTo(-18, -48); g.stroke();
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(-18, -88); g.lineTo(-46, -46); g.lineTo(10, -46); g.fill();
  });
  const post = new T.MeshStandardMaterial({ color: 0x8b9094, roughness: 0.5, metalness: 0.7 });
  const add = (u, v, face, texture, w, h, lift = 0.17) => {
    const [x, z] = fromUV(u, v), y = ground(x, z) + ROAD_LIFT + lift;
    const g = new T.Group(); g.name = 'lombard:sign';
    const pole = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 2.9, 6), post); pole.position.y = 1.45;
    const front = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: texture, roughness: 0.6, metalness: 0.1, alphaTest: 0.5 }));
    const back = new T.Mesh(new T.PlaneGeometry(w, h), texture === bends ? new T.MeshStandardMaterial({ map: texture, color: 0x55585a, alphaTest: 0.5 }) : post);
    front.position.set(0, 2.9 - h / 2, -0.035); front.rotation.y = Math.PI; back.position.set(0, 2.9 - h / 2, 0.034);
    g.add(pole, front, back);
    g.position.set(x, y, z); g.rotation.y = -headingOf(face[0], face[1]);
    root.add(g);
  };
  for (const [u, v, face, kind] of SIGN_SITES) kind === 'limit' ? add(u, v, [face, 0], limit, 0.61, 0.76) : kind === 'bends' ? add(u, v, [face, 0], bends, 1.15, 1.15) : add(u, v, [face, 0], doNotEnter, 0.76, 0.76);
  return SIGN_SITES.length;
}

/**
 * The visitors. Each: [u, v, lift, facing (du, dv), pose]. Poses: 'photo' (a phone held up), 'stand', 'point',
 * 'pair' (turned to a companion), 'walk' (up and down the stairs).
 */
export function visitorPlan() {
  const out = [], r = (k, n) => hash(k, n);
  const crowd = (n, u0, u1, v0, v1, lift, face, key) => {
    for (let i = 0; i < n; i++) {
      const u = u0 + (u1 - u0) * r(key, i), v = v0 + (v1 - v0) * r(key + 1, i), p = r(key + 2, i);
      const turn = (r(key + 3, i) - 0.5) * 0.9, c = Math.cos(turn), s = Math.sin(turn);
      out.push({ u, v, lift, face: [face[0] * c - face[1] * s, face[0] * s + face[1] * c], pose: p < 0.45 ? 'photo' : p < 0.7 ? 'stand' : p < 0.85 ? 'point' : 'pair', seed: Math.floor(r(key + 4, i) * 1e6) });
    }
  };
  // the top: on Hyde's sidewalk either side of the mouth, behind the posts, looking down the bends to Coit Tower
  crowd(4, HYDE_KERB_U + 1.1, BLOCK_U0 + 0.4, 6.4, 11.4, 0.17, [1, -0.15], 11);
  crowd(3, HYDE_KERB_U + 1.1, BLOCK_U0 + 0.4, -7.0, -4.6, 0.17, [1, 0.2], 21);
  // the bottom: on the walks either side of the mouth, looking up the hill
  crowd(6, BLOCK_U1 + 0.8, LEAVENWORTH_KERB_U - 1.1, 4.4, 10.8, 0.17, [-1, -0.25], 31);
  crowd(5, BLOCK_U1 + 0.8, LEAVENWORTH_KERB_U - 1.1, -6.8, -3.8, 0.17, [-1, 0.3], 41);
  // on the stairs
  for (let i = 0; i < 5; i++) {
    const north = i % 2 === 0, [a, b] = north ? STAIR_NORTH : STAIR_SOUTH, u = BLOCK_U0 + 12 + i * 23.5 + r(61, i) * 5;
    if (north && u > 52 && u < 70) continue;
    out.push({ u, v: a + (b - a) * (0.3 + 0.4 * r(62, i)), lift: 0.03, face: [r(63, i) < 0.5 ? 1 : -1, 0], pose: r(64, i) < 0.35 ? 'photo' : 'walk', seed: Math.floor(r(65, i) * 1e6) });
  }
  return out;
}

function* visitorSteps(root, ground) {
  const plan = visitorPlan(), figures = new Figures(plan.length + 2);
  yield; // (the shapes of the figures take as long as all that follows)
  figures.group.name = 'lombard:visitors';
  for (const k in figures.m) figures.m[k].mesh.castShadow = false;
  root.add(figures.group);
  const PACE = 7, shadow = [], phones = bodiesHere() ? createPhones(root, plan.length) : null;
  const cast = plan.map((p, i) => {
    const m = crowdMember(p.seed, { slot: i, height: 1.56 + 0.28 * hash(p.seed, 1), build: hash(p.seed, 2) * 1.4 - 0.7 }), d = m.d;
    const heading = headingOf(p.face[0], p.face[1]), pose = { hTurn: (hash(p.seed, 3) - 0.5) * 0.5 };
    if (p.pose === 'photo' && phones) Object.assign(pose, photoArms(d, 0, p.seed), { cBend: -0.04 });
    else if (p.pose === 'photo') { pose.handR = { c: [-0.14, 0.02, -0.36] }; pose.handL = { c: [0.14, 0.0, -0.36] }; pose.hNod = -0.08; pose.cBend = -0.04; }
    else if (p.pose === 'point') { pose.handR = { c: [0.12, 0.12, -0.56] }; pose.hNod = -0.1; }
    else if (p.pose === 'pair') { pose.cTurn = 0.5; pose.hTurn = 0.6; pose.handL = { c: [-0.02, -0.34, -0.2] }; }
    const at = (u) => { const [x, z] = fromUV(u, p.v); return [x, ground(x, z) + ROAD_LIFT + p.lift, z]; };
    const [wx, wy, wz] = at(p.u);
    // the phone between the hands
    const after = p.pose !== 'photo' ? undefined : (e, joints) => {
      if (phones) { phones.put(e, joints); return; }
      const c = Math.cos(e.wh), s = Math.sin(e.wh), W = (v) => [e.wx + v[0] * c - v[2] * s, e.wy + v[1], e.wz + v[0] * s + v[2] * c];
      const a = W(joints.wrL), b = W(joints.wrR);
      figures.limb([a[0] * 0.7 + b[0] * 0.3, a[1] + 0.03, a[2] * 0.7 + b[2] * 0.3], [a[0] * 0.3 + b[0] * 0.7, b[1] + 0.03, a[2] * 0.3 + b[2] * 0.7], 0.045, [0.02, 0.02, 0.025]);
    };
    shadow.push([wx, wy + 0.012, wz]);
    return { m, d, i, p, at, still: pose, wx, wy, wz, wh: heading, pose, after };
  });
  const M = new T.Matrix4();
  let blobs = null;
  const people = (t) => {
    phones?.begin();
    for (const e of cast) {
      const { p, d } = e;
      if (p.pose !== 'walk') { e.pose = alive(e.still, t, p.seed); continue; }
      const go = thereAndBack(t + p.seed % 37, PACE, 0.75), dir = Math.sign(p.face[0]) || 1;
      [e.wx, e.wy, e.wz] = e.at(p.u + dir * (go.s - PACE / 2));
      e.wh = headingOf(p.face[0], p.face[1]) + go.turn;
      e.pose = go.moving ? walk(d, go.metres / (0.9 * d.H / 1.72), { stride: 0.45 * d.H / 1.72 }) : alive(stand(d), t, p.seed);
      blobs?.setMatrixAt(e.i, M.makeTranslation(e.wx, e.wy + 0.012, e.wz));
    }
    if (blobs) blobs.instanceMatrix.needsUpdate = true;
    return cast;
  };
  livingCrowd(root, figures, people, { centre: fromUV((BLOCK_U0 + BLOCK_U1) / 2, 2), radius: 190, shade: 0, drawn: () => phones?.end() });
  // a soft dark patch under each person
  const disc = new T.CircleGeometry(0.36, 10).rotateX(-Math.PI / 2);
  blobs = new T.InstancedMesh(disc, new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), shadow.length);
  shadow.forEach((p, i) => blobs.setMatrixAt(i, M.makeTranslation(p[0], p[1], p[2])));
  blobs.name = 'lombard:visitor shadows'; blobs.renderOrder = 2;
  root.add(blobs);
  return plan.length;
}

/** All of it, in steps (air-perf/steps.mjs). Returns { info }. */
export function* propsSteps(root, ground, { shadows = true, trigger = null } = {}) {
  // the model files are fetched when the block is first drawn near (trigger: a mesh of the near tier)
  let trees = { loaded: 0, failed: 0 }, lampState = { loaded: 0 };
  const load = () => { trees = place(root, ground, TREES, { shadows }); lampState = lamps(root, ground, { shadows }); };
  if (trigger) { const before = trigger.onBeforeRender; trigger.onBeforeRender = function (...args) { trigger.onBeforeRender = before; load(); before?.apply(this, args); }; } else load();
  const signCount = signs(root, ground);
  yield;
  const people = yield* visitorSteps(root, ground);
  return { info: () => ({ trees: TREES.length, treeFiles: trees.loaded, treeFilesFailed: trees.failed, lamps: LAMP_SITES.length, lampModel: lampState.loaded, signs: signCount, visitors: people }) };
}
