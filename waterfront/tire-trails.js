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
  const dropsGeo = new T.BufferGeometry();
  const dropsPos = new T.Float32BufferAttribute(new Float32Array(DROPS * 3), 3).setUsage(
    T.DynamicDrawUsage,
  );
  // Diameter, density and trailing velocity for the same 96 points. Keep the built-in depth, fog and weather tint.
  const wake = new T.BufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(T.DynamicDrawUsage);
  dropsGeo.setAttribute('wake', wake);
  dropsGeo.setAttribute('position', dropsPos);
  dropsGeo.setDrawRange(0, 0);
  const droplets = new T.Points(
    dropsGeo,
    new T.PointsMaterial({
      color: 0xadb6ba,
      size: 1,
      opacity: 0.39,
      transparent: true,
      depthWrite: false,
    }),
  );
  // Project the spray's motion relative to its wheel into the camera. Narrow
  // the soft edge across that direction, leaving the long axis down the wake.
  droplets.material.onBeforeCompile = (shader) => {
    const varyings = 'varying float vDensity; varying vec2 vTrail;\n';
    shader.vertexShader = 'attribute vec4 wake;\n' + varyings + shader.vertexShader.replace('gl_PointSize = size;', `
      gl_PointSize = size * wake.x;
      vDensity = wake.y;
      vec3 flow = mat3(modelViewMatrix) * vec3(wake.z, 0.0, wake.w);
      vec2 trail = flow.xy * -mvPosition.z + mvPosition.xy * flow.z;
      vTrail = trail / max(length(trail), 0.001);
    `);
    shader.fragmentShader = varyings + shader.fragmentShader.replace('#include <map_particle_fragment>', `
      vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
      float across = dot(p, vec2(-vTrail.y, vTrail.x));
      float mist = max(0.0, 1.0 - dot(p, p) - 0.9 * across * across);
      diffuseColor.a *= mist * mist * vDensity;
    `);
  };
  droplets.name = 'Water displaced by tyres';
  droplets.frustumCulled = false;
  scene.add(droplets);
  // Turf, sand and marsh that the tyres lift, measured per wheel.
  const soil = createSoil(ground),
    soilView = createSoilView(scene, soil);
  const last = Array(4).fill(null),
    parts = Array.from({ length: DROPS }, () => ({ life: 0 })),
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
      // Close the gaps at road speed. At full spray, 4 tyres × 48/s × 0.42 s still fits the pool.
      emission[i] += p.spray * 48 * dt;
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
        const side = (i % 2 ? 1 : -1) * (0.7 + rand() * 1.8);
        const part = parts[drop];
        part.x = p.x - (0.23 * p.vx) / speed;
        part.y = y + 0.04;
        part.z = p.z - (0.23 * p.vz) / speed;
        part.vx = p.vx * 0.38 - (p.vz / speed) * side;
        part.vz = p.vz * 0.38 + (p.vx / speed) * side;
        part.trailX = part.vx - p.vx;
        part.trailZ = part.vz - p.vz;
        part.vy = 0.8 + rand() * 0.6;
        part.age = 0;
        part.life = 0.26 + rand() * 0.16;
        part.spread = (0.9 + rand()) * (0.5 + 0.5 * p.spray);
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
      if (!part.life) continue;
      part.age += dt;
      if (part.age >= part.life) {
        part.life = 0;
        continue;
      }
      part.vx *= 1 - 2.4 * dt;
      part.vz *= 1 - 2.4 * dt;
      part.vy -= 3.3 * dt;
      part.x += part.vx * dt;
      part.z += part.vz * dt;
      part.y += part.vy * dt;
      const age = part.age / part.life;
      wake.setXYZW(n, 0.38 + part.spread * age * (2 - age), (1 - age) ** 2, part.trailX, part.trailZ);
      dropsPos.setXYZ(n++, part.x, part.y, part.z);
    }
    dropsGeo.setDrawRange(0, n);
    droplets.visible = n > 0;
    if (n) dropsPos.needsUpdate = wake.needsUpdate = true;
    streaks.visible = time - lastMark < LIFETIME;
  }
  function reset() {
    last.fill(null);
    for (const part of parts) part.life = 0;
    seed = 41;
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
