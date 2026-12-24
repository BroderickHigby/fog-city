import * as T from 'three';
import { createSoil } from './contact-effects/soil.mjs';
import { createSoilView } from './contact-effects/soil-view.js';

const SEGMENTS = 1280,
  DROPS = 96,
  LIFETIME = 32;
// How bright the unlit marks and drops are drawn: without this they glow on dark ground.
const DIM = { night: 0.2, 'blue-hour': 0.4, dusk: 0.5, fog: 0.8 };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createTireTrails(scene, ground, curbs) {
  const geometry = new T.BufferGeometry();
  const position = new T.Float32BufferAttribute(new Float32Array(SEGMENTS * 6 * 3), 3).setUsage(
    T.DynamicDrawUsage,
  );
  const tint = new T.Float32BufferAttribute(new Float32Array(SEGMENTS * 6 * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', tint);
  geometry.setDrawRange(0, 0);
  const colors = {
    pavement: new T.Color(0.025, 0.022, 0.02),
    meadow: new T.Color('#5c6142'),
    sand: new T.Color('#978466'),
    wetland: new T.Color('#655949'),
  };
  const opacity = { pavement: 0.6, meadow: 0.16, sand: 0.25, wetland: 0.24 };
  const uv = new Float32Array(SEGMENTS * 12);
  for (let n = 0; n < SEGMENTS; n++) uv.set([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], n * 12);
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  const imprint = document.createElement('canvas');
  imprint.width = 32;
  imprint.height = 1;
  const ink = imprint.getContext('2d'),
    edge = ink.createLinearGradient(0, 0, 32, 0);
  edge.addColorStop(0, 'rgba(255,255,255,0)');
  edge.addColorStop(0.18, 'white');
  edge.addColorStop(0.81, 'white');
  edge.addColorStop(1, 'rgba(255,255,255,0)');
  ink.fillStyle = edge;
  ink.fillRect(0, 0, 32, 1);
  const paint = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(imprint),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const streaks = new T.Mesh(geometry, paint);
  streaks.name = 'Tire impressions';
  streaks.frustumCulled = false;
  streaks.renderOrder = 1;
  scene.add(streaks);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d'),
    mist = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  mist.addColorStop(0, 'rgba(255,255,255,.8)');
  mist.addColorStop(0.45, 'rgba(255,255,255,.38)');
  mist.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, 32, 32);
  const sprite = new T.CanvasTexture(canvas);
  const dropsGeo = new T.BufferGeometry();
  const dropsPos = new T.Float32BufferAttribute(new Float32Array(DROPS * 3), 3).setUsage(
    T.DynamicDrawUsage,
  );
  dropsGeo.setAttribute('position', dropsPos);
  dropsGeo.setDrawRange(0, 0);
  const droplets = new T.Points(
    dropsGeo,
    new T.PointsMaterial({
      map: sprite,
      color: 0xadb6ba,
      size: 0.145,
      opacity: 0.37,
      transparent: true,
      depthWrite: false,
    }),
  );
  droplets.name = 'Water displaced by tyres';
  droplets.frustumCulled = false;
  scene.add(droplets);
  // Turf, sand and marsh that the tyres lift, measured per wheel.
  const soil = createSoil(ground),
    soilView = createSoilView(scene, soil);
  const last = Array(4).fill(null),
    parts = Array(DROPS).fill(null),
    emission = [0, 0, 0, 0];
  const born = new Float64Array(SEGMENTS).fill(-Infinity),
    strength = new Float32Array(SEGMENTS);
  let segment = 0,
    used = 0,
    drop = 0,
    time = 0,
    seed = 41,
    fadeAt = 0,
    lastMark = -Infinity,
    softSegments = 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function print(start, end, intensity) {
    const dx = end.x - start.x,
      dz = end.z - start.z,
      length = Math.hypot(dx, dz);
    if (length < 0.18 || length > 2.5) return false;
    const nx = (-dz * 0.092) / length,
      nz = (dx * 0.092) / length;
    const sy = start.y,
      ey = end.y;
    const corners = [
      [start.x - nx, sy, start.z - nz],
      [start.x + nx, sy, start.z + nz],
      [end.x + nx, ey, end.z + nz],
      [end.x - nx, ey, end.z - nz],
    ];
    const surface = end.surface,
      color = colors[surface],
      alpha = opacity[surface] * intensity;
    let index = 6 * segment;
    for (const point of [0, 1, 2, 0, 2, 3]) {
      position.setXYZ(index, ...corners[point]);
      tint.setXYZW(index, color.r, color.g, color.b, alpha);
      index++;
    }
    born[segment] = lastMark = time;
    strength[segment] = alpha;
    if (surface !== 'pavement') softSegments++;
    segment = (segment + 1) % SEGMENTS;
    used = Math.min(SEGMENTS, used + 1);
    position.needsUpdate = tint.needsUpdate = true;
    geometry.setDrawRange(0, used * 6);
    return true;
  }
  function tick(patches, dt) {
    time += dt;
    soil.tick(patches, dt);
    soilView.update();
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i],
        intensity = Math.max(p.rubber, p.compression),
        needsMark = intensity > 0.045,
        prior = last[i];
      emission[i] += p.spray * 13 * dt;
      if (!needsMark && emission[i] < 1) {
        last[i] = null;
        continue;
      }
      const curb = curbs.contact(p.x, p.z);
      const y = ground(p.x, p.z) + (p.surface !== 'pavement' ? 0.055 : curb > 0 ? 0.232 + curb : 0.216);
      if (needsMark) {
        const next = { x: p.x, y, z: p.z, surface: p.surface };
        if (
          !prior ||
          prior.surface !== p.surface ||
          Math.hypot(p.x - prior.x, p.z - prior.z) > 2.5 ||
          print(prior, next, intensity)
        )
          last[i] = next;
      } else last[i] = null;
      if (emission[i] >= 1) {
        emission[i] %= 1;
        const speed = Math.hypot(p.vx, p.vz) || 1;
        const side = (i % 2 ? 1 : -1) * (0.45 + rand() * 1.3);
        parts[drop] = {
          x: p.x - (0.23 * p.vx) / speed,
          y: y + 0.04,
          z: p.z - (0.23 * p.vz) / speed,
          vx: p.vx * 0.38 - (p.vz / speed) * side,
          vz: p.vz * 0.38 + (p.vx / speed) * side,
          vy: 0.65 + rand() * 0.8,
          age: 0,
          life: 0.26 + rand() * 0.16,
        };
        drop = (drop + 1) % DROPS;
      }
    }
    if (time >= fadeAt) {
      fadeAt = time + 0.3;
      for (let i = 0; i < used; i++) {
        const age = time - born[i];
        if (age < LIFETIME - 5 || born[i] === -Infinity) continue;
        const alpha = strength[i] * clamp((LIFETIME - age) / 5, 0, 1);
        for (let j = i * 6; j < i * 6 + 6; j++) tint.setW(j, alpha);
        if (!alpha) born[i] = -Infinity;
        tint.needsUpdate = true;
      }
    }
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      part.age += dt;
      if (part.age >= part.life) {
        parts[i] = null;
        continue;
      }
      part.vx *= 1 - 2.4 * dt;
      part.vz *= 1 - 2.4 * dt;
      part.vy -= 3.3 * dt;
      part.x += part.vx * dt;
      part.z += part.vz * dt;
      part.y += part.vy * dt;
      dropsPos.setXYZ(n++, part.x, part.y, part.z);
    }
    dropsGeo.setDrawRange(0, n);
    droplets.visible = n > 0;
    if (n) dropsPos.needsUpdate = true;
    streaks.visible = time - lastMark < LIFETIME;
  }
  function reset() {
    last.fill(null);
    parts.fill(null);
    emission.fill(0);
    born.fill(-Infinity);
    used = segment = drop = softSegments = 0;
    lastMark = -Infinity;
    geometry.setDrawRange(0, 0);
    dropsGeo.setDrawRange(0, 0);
    streaks.visible = droplets.visible = false;
    soil.reset();
    soilView.update();
  }
  reset();
  const wetGray = droplets.material.color.clone();
  return {
    tick,
    setWeather(weather) {
      const light = DIM[weather] ?? 1;
      paint.color.setScalar(light);
      droplets.material.color.copy(wetGray).multiplyScalar(light);
    },
    reset,
    info: () => ({ softSegments, segments: used, drops: dropsGeo.drawRange.count, soil: soil.info() }),
  };
}
