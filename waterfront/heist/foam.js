// White water behind the boats of the heist: a trail that widens and fades, and the sheets of spray at the bow. One draw
// for all trails and one for all sheets; no texture (the holes in the foam are a small noise in the shader).
import * as T from 'three';

const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }`;
const END = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const paint = (body, uniforms) => new T.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, fog: false,
  vertexShader: `attribute vec3 foam; varying vec3 vFoam; varying vec3 vAt; void main(){ vFoam = foam; vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }`,
  fragmentShader: `uniform float time; uniform vec3 light; varying vec3 vFoam; varying vec3 vAt; ${NOISE} void main(){ ${body} ${END}` });

const POINTS = 44, EVERY = 3.2; // points of a trail, and metres between two
const SHEET = 7;                // steps along a sheet of spray

export function createFoam(count) {
  const group = new T.Group(), time = { value: 0 }, light = { value: new T.Color('#e9f1f4') };
  // ---- the trails: foam = (across -1..1, age 0..1, strength) ----
  const vertices = count * POINTS * 2, at = new T.BufferAttribute(new Float32Array(vertices * 3), 3), foam = new T.BufferAttribute(new Float32Array(vertices * 3), 3), index = [];
  for (let b = 0; b < count; b++) for (let i = 0; i < POINTS - 1; i++) { const k = (b * POINTS + i) * 2; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  at.setUsage(T.DynamicDrawUsage); foam.setUsage(T.DynamicDrawUsage);
  const g = new T.BufferGeometry(); g.setAttribute('position', at); g.setAttribute('foam', foam); g.setIndex(index);
  const trails = new T.Mesh(g, paint(`
    float edge = abs(vFoam.x), age = vFoam.y;
    float n = noise(vAt.xz * 1.1) * 0.5 + noise(vAt.xz * 3.7 + time * 0.4) * 0.5;
    float arms = smoothstep(0.5, 0.85, edge) * smoothstep(1.0, 0.86, edge), churn = 1.0 - smoothstep(0.1, 0.62, edge + age * 0.25);
    float full = max(arms * 0.8, churn), cut = 0.22 + age * 0.6 + (1.0 - full) * 0.35;
    float a = full * smoothstep(cut, cut + 0.3, n) * pow(1.0 - age, 1.1) * vFoam.z;
    if (a < 0.01) discard;
    gl_FragColor = vec4(light, a * 0.92);`, { time, light }));
  // ---- the sheets: foam = (along 0..1, up 0..1, strength) ----
  const sheetSize = count * 2 * (SHEET + 1) * 2, sAt = new T.BufferAttribute(new Float32Array(sheetSize * 3), 3), sFoam = new T.BufferAttribute(new Float32Array(sheetSize * 3), 3), sIndex = [];
  for (let b = 0; b < count * 2; b++) for (let i = 0; i < SHEET; i++) { const k = (b * (SHEET + 1) + i) * 2; sIndex.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  sAt.setUsage(T.DynamicDrawUsage); sFoam.setUsage(T.DynamicDrawUsage);
  const sg = new T.BufferGeometry(); sg.setAttribute('position', sAt); sg.setAttribute('foam', sFoam); sg.setIndex(sIndex);
  const sheets = new T.Mesh(sg, paint(`
    float n = noise(vec2(vFoam.x * 9.0 - time * 7.0, vFoam.y * 3.0 - time * 3.0)) * 0.55 + noise(vec2(vFoam.x * 26.0 - time * 16.0, vFoam.y * 9.0)) * 0.45;
    float a = smoothstep(vFoam.y * 0.9, vFoam.y * 0.9 + 0.3, n + 0.1) * smoothstep(0.0, 0.12, vFoam.x) * (1.0 - vFoam.x) * (1.0 - vFoam.y) * vFoam.z;
    if (a < 0.01) discard;
    gl_FragColor = vec4(light, a);`, { time, light }));
  for (const m of [trails, sheets]) { m.frustumCulled = false; group.add(m); }
  trails.renderOrder = 2; sheets.renderOrder = 3;

  const lines = Array.from({ length: count }, () => []);
  return {
    group,
    clear() { for (const l of lines) l.length = 0; },
    /** boats: [{ x, z, y, heading, speed, slide, air } or null], one place each; day 0..1: how light it is. */
    update(boats, dt, day = 1) {
      time.value = (time.value + dt) % 600;
      light.value.set('#e9f1f4').multiplyScalar(.18 + .82 * day);
      for (let b = 0; b < count; b++) {
        const o = boats[b] ?? null, line = lines[b];
        const fx = o ? Math.sin(o.heading) : 0, fz = o ? -Math.cos(o.heading) : 0, fast = o ? Math.min(1, Math.max(0, (Math.abs(o.speed) - 3) / 22)) : 0;
        const stern = o && { x: o.x - fx * 4.4, z: o.z - fz * 4.4 };
        if (o) {
          const last = line[0];
          if (last && Math.hypot(last.x - stern.x, last.z - stern.z) > 60) line.length = 0; // (it was put somewhere else)
          if (!line.length || Math.hypot(line[0].x - stern.x, line[0].z - stern.z) >= EVERY) { line.unshift({ x: stern.x, z: stern.z, rx: -fz, rz: fx, w: o.air ? 0 : fast, t: 0 }); if (line.length > POINTS - 1) line.pop(); }
        } else line.length = 0;
        for (const p of line) p.t += dt;
        for (let i = 0; i < POINTS; i++) {
          const k = (b * POINTS + i) * 2, p = i === 0 && stern ? { ...stern, rx: -fz, rz: fx, w: o.air ? 0 : fast, t: 0 } : line[Math.min(i - 1, line.length - 1)];
          const wide = p ? 1.3 + Math.min(8, p.t * 2.6) : 0, age = Math.min(1, i / (POINTS - 1));
          for (const s of [-1, 1]) {
            const v = k + (s > 0 ? 1 : 0);
            at.setXYZ(v, p ? p.x + p.rx * wide * s : 0, .16, p ? p.z + p.rz * wide * s : 0);
            foam.setXYZ(v, s, age, p ? p.w : 0);
          }
        }
        for (const s of [-1, 1]) for (let i = 0; i <= SHEET; i++) {
          const k = ((b * 2 + (s > 0 ? 1 : 0)) * (SHEET + 1) + i) * 2, u = i / SHEET, on = o && !o.air ? fast * (1 + .5 * Math.min(1, Math.max(0, s * (o.slide ?? 0) / 6))) : 0;
          const along = 2.2 - u * 8.4, out = 1.05 + u * 2.7, up = (.35 + 1.25 * fast) * Math.sin(Math.PI * Math.min(1, .12 + u * .88));
          for (const top of [0, 1]) {
            const side = s * (out + top * (.5 + .9 * u));
            sAt.setXYZ(k + top, o ? o.x + fx * along - fz * side : 0, top ? .2 + up : .05, o ? o.z + fz * along + fx * side : 0);
            sFoam.setXYZ(k + top, u, top, on);
          }
        }
      }
      at.needsUpdate = foam.needsUpdate = sAt.needsUpdate = sFoam.needsUpdate = true;
    },
  };
}
