import * as T from 'three';
import { LOOP_WORKS } from './loop-catalog.mjs';
import { SculptureKit } from './sculpture-kit.js';
import { PORT_MODELS } from './port-models.js';
import { PARK_MODELS } from './park-models.js';
import { createRainbowPond } from './rainbow-falls.js';
import { NAGA_SITE } from './pond-site.mjs';

const MODELS = { ...PORT_MODELS, ...PARK_MODELS };
export const LOOP_MODEL_IDS = Object.freeze(Object.keys(MODELS));
const YAW = {
  naga: NAGA_SITE.yaw,
  // Nose south-east, parallel to Marina Blvd (bearing 128.5 deg), grounded wing toward the street.
  'launch-intention': -2.243,
  echoes: -0.93,
  corpus: -0.75,
  'hope-peace': -1.03,
  'desert-shark': -0.72,
  'atabeys-treasure': -1.55,
  lips: -1.22,
  individuality: -1.49,
};
const PAINTED = new Set([
  'runaway-machine',
  'pulse-portal',
  'lips',
  'smile',
  'kind',
  'the-jax',
  'octavius',
  'desert-shark',
  'tires-to-totems',
  'individuality',
]);
const EXISTING = new Set(['got-framed', 'coralee']);

export function loopGeometry(id, detail) {
  const kit = new SculptureKit(detail);
  MODELS[id](kit);
  const geometry = kit.finish();
  // The standing serpent spans about 100 ft across Rainbow Falls Pond.
  if (id === 'naga') geometry.scale(1.11, 1, 1);
  return geometry;
}

// Intersect the low mesh at bumper, door and shoulder height. This leaves portal
// openings, raised fins and the space between separate sculptures passable.
function contactCircles(item) {
  const { work, cached } = item;
  const g = (cached.far ??= loopGeometry(work.id, false));
  const pos = g.getAttribute('position'),
    ix = g.index.array,
    points = new Map();
  const yaw = YAW[work.id] ?? 0,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  for (let i = 0; i < ix.length; i += 3) {
    const t = [ix[i], ix[i + 1], ix[i + 2]];
    for (const h of [0.26, 0.73, 1.23]) {
      const hits = [];
      for (let k = 0; k < 3; k++) {
        const a = t[k],
          b = t[(k + 1) % 3],
          ya = pos.getY(a),
          yb = pos.getY(b);
        if (ya > h === yb > h) continue;
        const u = (h - ya) / (yb - ya);
        hits.push([pos.getX(a) + (pos.getX(b) - pos.getX(a)) * u, pos.getZ(a) + (pos.getZ(b) - pos.getZ(a)) * u]);
      }
      if (hits.length !== 2) continue;
      const [[x, z], [xx, zz]] = hits,
        dx = xx - x,
        dz = zz - z,
        n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.46));
      for (let k = 0; k <= n; k++) {
        const lx = x + (dx * k) / n,
          lz = z + (dz * k) / n,
          key = Math.round(lx / 0.36) + ',' + Math.round(lz / 0.36);
        if (!points.has(key))
          points.set(key, {
            x: work.x + c * lx + s * lz,
            z: work.z - s * lx + c * lz,
            r: 0.24,
            person: false,
            art: work.id,
          });
      }
    }
  }
  return [...points.values()];
}

export function createLoopGallery(parent, ground, low = false, shadows = true) {
  const metal = new T.MeshStandardMaterial({
    name: 'sculpted metal',
    vertexColors: true,
    side: T.DoubleSide,
    metalness: 0.52,
    roughness: 0.43,
  });
  const paint = new T.MeshStandardMaterial({
    name: 'pigment and ceramic',
    vertexColors: true,
    side: T.DoubleSide,
    metalness: 0.15,
    roughness: 0.48,
  });
  const root = new T.Group();
  root.name = 'city public art';
  parent.add(root);
  const pond = createRainbowPond(root, ground);
  const inventory = LOOP_WORKS.map((work) =>
    work.id === 'naga' ? { ...work, x: NAGA_SITE.x, z: NAGA_SITE.z } : work,
  )
    .filter((w) => !EXISTING.has(w.id))
    .map((work) => ({
      work,
      y: work.id === 'naga' ? pond.waterY : ground(work.x, work.z),
      object: null,
      cached: {},
      level: 'off',
    }));
  const near = low ? 52 : 100,
    far = low ? 210 : 400;
  let visible = 0;
  function update(viewer, seconds) {
    if (!viewer) return;
    visible = 0;
    for (const item of inventory) {
      const { work } = item;
      if (item.away) continue;
      const d2 = (viewer.x - work.x) ** 2 + (viewer.z - work.z) ** 2;
      const nearThreshold = near + (item.level === 'near' ? 12 : 0),
        farThreshold = far + (item.level !== 'off' ? 24 : 0);
      const level = d2 > farThreshold ** 2 ? 'off' : d2 <= nearThreshold ** 2 ? 'near' : 'far';
      if (level !== 'off') visible++;
      if (level === item.level) continue;
      item.level = level;
      if (level === 'off') {
        if (item.object) item.object.visible = false;
        continue;
      }
      item.cached[level] ??= loopGeometry(work.id, level === 'near');
      if (!item.object) {
        const obj = new T.Mesh(item.cached[level], PAINTED.has(work.id) ? paint : metal);
        obj.name = 'public-art:' + work.id;
        obj.userData.artist = work.artist;
        obj.position.set(work.x, item.y, work.z);
        obj.rotation.y = YAW[work.id] || 0;
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
        obj.receiveShadow = true;
        item.object = obj;
        root.add(obj);
      }
      item.object.geometry = item.cached[level];
      item.object.castShadow = shadows && !low && level === 'near';
      item.object.visible = true;
    }
    pond.update(inventory.find((it) => it.work.id === 'naga').level !== 'off', seconds);
  }
  /**
   * The works a race course runs through (SMiLE and KiND stand on John F Kennedy Dr), off the street for the
   * race: not drawn and not solid. `on(x, z)` says whether a point is on the course; null puts them back.
   */
  function setAside(on) {
    for (const item of inventory) {
      item.away = Boolean(on?.(item.work.x, item.work.z));
      if (!item.away) continue;
      item.level = 'off';
      if (item.object) item.object.visible = false;
    }
  }
  function info() {
    return {
      total: LOOP_WORKS.length,
      models: inventory.length,
      visible,
      installations: inventory.map(({ work, y, level, object, away }) => ({
        id: work.id,
        x: work.x,
        y,
        z: work.z,
        lod: level,
        away: Boolean(away),
        triangles: level === 'off' ? 0 : object?.geometry.index.count / 3 || 0,
      })),
    };
  }
  function nearby(p, reach) {
    const out = [];
    for (const item of inventory) {
      if (item.away) continue;
      if (Math.hypot(p.x - item.work.x, p.z - item.work.z) > reach + 24) continue;
      item.contacts ??= contactCircles(item);
      for (const c of item.contacts) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push(c);
    }
    return out;
  }
  return {
    update,
    info,
    nearby,
    setAside,
    dispose() {
      pond.dispose();
      parent.remove(root);
      for (const it of inventory) for (const g of Object.values(it.cached)) g.dispose();
      paint.dispose();
      metal.dispose();
    },
  };
}
