// The saucer of Twin Peaks: turned like a pot, plate by plate, with its driver under the glass. Our own design, made in
// code when the player comes near: two draws (metal; light: the lamps, the glass and the beam), no file to load.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const R = 13; // (26 m across: as wide as a house lot is deep)
/** Half of its cut, from the belly's middle to the dome's foot: [radius, height, color, roughness]. */
const CUT = [[0, -2.3, '#23272c', .5], [2.6, -2.3, '#23272c', .5], [2.9, -2.75, '#8b939b', .3], [3.7, -2.75, '#8b939b', .3], [4.0, -2.2, '#5a626b', .35], [7.6, -1.75, '#aab2ba', .24], [7.7, -1.62, '#30363d', .5], [8.0, -1.6, '#aab2ba', .24], [11.4, -.75, '#aab2ba', .24], [11.6, -.6, '#30363d', .5], [12.6, -.42, '#c9a24a', .28], [13, -.05, '#e0bd62', .24], [12.8, .28, '#c9a24a', .28], [11.7, .5, '#30363d', .5], [11.4, .66, '#b9c1c8', .22], [7.9, 1.55, '#b9c1c8', .22], [7.7, 1.52, '#30363d', .5], [7.4, 1.68, '#b9c1c8', .22], [4.9, 2.25, '#b9c1c8', .22], [4.7, 2.5, '#c9a24a', .28], [4.2, 2.55, '#c9a24a', .28], [4.0, 2.2, '#1d2125', .6], [0, 2.1, '#1d2125', .6]];
const LAMPS = 18;

function paint(g, color) {
  const c = new T.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  g.setAttribute('rough', new T.BufferAttribute(new Float32Array(n).fill(0.55), 1));
  return g.index ? g.toNonIndexed() : g;
}
const ball = (r, x, y, z, sx, sy, sz, color, turn = 0) => paint(new T.SphereGeometry(r, 20, 14).scale(sx, sy, sz).rotateZ(turn).translate(x, y, z), color);

function hull() {
  const seg = 72, parts = [], pos = [], col = [], rough = [], uv = [], a = new T.Color(), b = new T.Color();
  for (let i = 0; i + 1 < CUT.length; i++) {
    const [r0, y0, c0, k0] = CUT[i], [r1, y1, c1, k1] = CUT[i + 1];
    a.set(c0); b.set(k1 > 0.45 ? c0 : c1);
    for (let j = 0; j < seg; j++) {
      const p = (j / seg) * Math.PI * 2, q = ((j + 1) / seg) * Math.PI * 2, v = (r, y, w) => [Math.sin(w) * r, y, Math.cos(w) * r];
      // (each sixth of the ring is a plate a little darker or lighter: riveted by hand, somewhere far away)
      const shade = r1 > 5 && r1 < 12 ? 0.86 + 0.24 * (((Math.floor((j * 24) / seg) * 7 + i * 5) % 11) / 11) : 1;
      for (const [t, c, k] of [[v(r0, y0, p), a, k0], [v(r0, y0, q), a, k0], [v(r1, y1, q), b, k1], [v(r0, y0, p), a, k0], [v(r1, y1, q), b, k1], [v(r1, y1, p), b, k1]]) { pos.push(...t); col.push(c.r * shade, c.g * shade, c.b * shade); rough.push(k); uv.push(0, 0); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('rough', new T.Float32BufferAttribute(rough, 1)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  // round around the ring, sharp from plate to plate
  g.computeVertexNormals();
  const n = g.attributes.normal, P = g.attributes.position;
  for (let i = 0; i < n.count; i++) { const l = Math.hypot(n.getX(i), n.getZ(i)), d = Math.hypot(P.getX(i), P.getZ(i)); if (d > 0.01) { const f = Math.sign(n.getX(i) * P.getX(i) + n.getZ(i) * P.getZ(i)) || 1; n.setXYZ(i, (P.getX(i) / d) * l * f, n.getY(i), (P.getZ(i) / d) * l * f); } }
  parts.push(g);
  // three fins of the gold ring, and the claw feet folded under the belly
  for (let i = 0; i < 3; i++) { const w = (i * Math.PI * 2) / 3; parts.push(paint(new T.BoxGeometry(0.35, 1.5, 4.4).translate(0, 1.5, 10).rotateX(0.05).rotateY(w), '#c9a24a')); }
  return mergeGeometries(parts);
}
/** The driver: a small green somebody with big eyes, two hands on the wheel. */
function driver() {
  const skin = '#5fae4a', dark = '#0a0d10';
  return mergeGeometries([ball(0.95, 0, 2.9, 0.1, 1, 0.9, 0.8, '#d8dde0'), ball(1.12, 0, 4.35, 0, 1.18, 1, 1, skin), ball(0.42, -0.5, 4.4, -0.86, 0.95, 1.25, 0.55, dark, 0.35), ball(0.42, 0.5, 4.4, -0.86, 0.95, 1.25, 0.55, dark, -0.35), ball(0.11, -0.4, 4.62, -1.1, 1, 1, 0.5, '#ffffff'), ball(0.11, 0.6, 4.62, -1.1, 1, 1, 0.5, '#ffffff'),
    ball(0.3, 0, 3.84, -0.93, 1.1, 0.22, 0.4, '#234a1c'), ball(0.1, -0.55, 5.85, 0, 1, 5, 1, skin, 0.25), ball(0.1, 0.55, 5.85, 0, 1, 5, 1, skin, -0.25), ball(0.24, -0.68, 6.3, 0, 1, 1, 1, '#ffd84a'), ball(0.24, 0.68, 6.3, 0, 1, 1, 1, '#ffd84a'),
    ball(0.2, -0.95, 3.0, -0.75, 1, 1, 3, skin, 0), ball(0.2, 0.95, 3.0, -0.75, 1, 1, 3, skin, 0), paint(new T.TorusGeometry(0.75, 0.12, 8, 24).rotateX(-0.9).translate(0, 3.1, -1.5), '#30363d')]);
}

/** Light: kind 0 a lamp (k: its number), 1 the glass, 2 the beam (its y from 0 at the saucer to 1 on the ground). */
function lights() {
  const parts = [], tag = (g, kind, k = 0) => { const h = g.index ? g.toNonIndexed() : g, n = h.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = kind; a[i * 2 + 1] = k; } h.setAttribute('kind', new T.BufferAttribute(a, 2)); h.deleteAttribute('uv'); return h; };
  for (let i = 0; i < LAMPS; i++) { const w = (i / LAMPS) * Math.PI * 2; parts.push(tag(new T.SphereGeometry(0.52, 10, 8).translate(Math.sin(w) * 9.6, -1.35, Math.cos(w) * 9.6), 0, i), tag(new T.SphereGeometry(0.34, 10, 8).translate(Math.sin(w + 0.17) * 12.95, 0, Math.cos(w + 0.17) * 12.95), 0, i + 5)); }
  parts.push(tag(new T.CylinderGeometry(2.55, 2.55, 0.1, 32).translate(0, -2.4, 0), 0, -1));
  parts.push(tag(new T.SphereGeometry(4.15, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.05, 1).translate(0, 2.4, 0), 1));
  const beam = new T.CylinderGeometry(1, 1, 1, 48, 10, true).translate(0, -0.5, 0);
  parts.push(tag(beam, 2));
  const spot = new T.CircleGeometry(1, 48).rotateX(-Math.PI / 2).translate(0, -1, 0);
  parts.push(tag(spot, 3));
  return mergeGeometries(parts);
}

export function createUfoBody(floor) {
  const root = new T.Group(); root.name = 'wild ufo';
  const metal = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 1, name: 'wild metal' });
  metal.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float rough; varying float vRough;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = rough;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRough;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * step(vRough, .54);');
  };
  metal.customProgramCacheKey = () => 'wild-metal';
  const u = { time: { value: 0 }, beam: { value: 0 }, tall: { value: 24 }, wide: { value: 6.5 }, hot: { value: 0 } };
  const light = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, name: 'wild light', uniforms: u,
    vertexShader: `attribute vec2 kind; uniform float beam, tall, wide; varying vec2 k; varying vec3 n, e, q;
      void main(){ k = kind; vec3 p = position; q = p;
        if (kind.x > 1.5) { float down = -p.y; float r = mix(2.4, wide, down); p = vec3(p.x * r, -2.4 - down * (tall - 2.6), p.z * r); if (beam < .01) p = vec3(0.); }
        vec4 v = modelViewMatrix * vec4(p, 1.); e = -normalize(v.xyz); n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform float time, beam, hot; varying vec2 k; varying vec3 n, e, q;
      void main(){ vec3 c; float a; float face = abs(dot(normalize(n), normalize(e)));
        if (k.x < .5) { float on = k.y < 0. ? .35 + .65 * beam : .35 + .65 * pow(.5 + .5 * sin(time * 5. - k.y * 1.05), 4.); vec3 tint = k.y < 0. ? vec3(.55, 1., .8) : mix(vec3(.02, .8, .4), vec3(1., .05, .35), step(.5, fract(k.y * .5))); c = tint * on * 1.3 + .35 * on * on * face * face; a = 1.; }
        else if (k.x < 1.5) { float f = pow(1. - face, 2.2); c = vec3(.16, .42, .4) * (.04 + .6 * f) + vec3(.9) * smoothstep(.985, .995, dot(normalize(n), normalize(vec3(-.4, .65, .6)))); a = .06 + .35 * f; }
        else if (k.x < 2.5) { float down = -q.y; float rings = .72 + .28 * sin(down * 34. + time * 9.); c = mix(vec3(.1, .8, .42), vec3(.7, .85, .25), hot) * rings * (.03 + .2 * pow(face, 1.6)) * beam * (1. - .45 * down); a = .1 * beam * face; }
        else { float d = length(q.xz); float ring = smoothstep(.12, .0, abs(d - .93)) + .45 * smoothstep(.07, .0, abs(fract(d * 3. + time * 1.2) - .5)) * d; c = mix(vec3(.08, .8, .4), vec3(.9, .8, .2), hot) * (.1 + .8 * ring) * beam * smoothstep(1., .97, d); a = .15 * beam * step(d, 1.); }
        gl_FragColor = vec4(c, a); \n#include <colorspace_fragment>\n }` });
  const ship = new T.Group(), body = new T.Mesh(hull(), metal), pilot = new T.Mesh(driver(), metal), lamps = new T.Mesh(lights(), light), D = new T.Vector3();
  body.castShadow = true; lamps.renderOrder = 5; lamps.frustumCulled = body.frustumCulled = pilot.frustumCulled = false;
  ship.add(body, pilot); root.add(ship, lamps);
  let t = 0, y = null, dive = 0;
  return {
    root, radius: R, at: ship.position,
    frame(dt, s, p, spot) {
      t += dt;
      // (it follows the hill slowly, as a boat does a swell)
      const ground = floor(s.x, s.z), want = Math.max(ground, floor(s.x + s.vx, s.z + s.vz)) + s.high;
      y = y === null || Math.abs(want - y) > 200 ? want : y + (want - y) * (1 - Math.exp(-dt * (s.mode === 'leave' ? 30 : 1.8)));
      const bob = Math.sin(t * 1.3) * 0.5;
      ship.position.set(s.x, y + bob, s.z);
      // it leans into its way, and its driver looks at the player
      const lx = Math.max(-0.3, Math.min(0.3, s.vz * 0.014)), lz = Math.max(-0.3, Math.min(0.3, -s.vx * 0.014)), k = 1 - Math.exp(-dt * 4);
      ship.rotation.x += (lx + Math.sin(t * 0.9) * 0.03 - ship.rotation.x) * k; ship.rotation.z += (lz + Math.cos(t * 1.1) * 0.03 - ship.rotation.z) * k;
      body.rotation.y = t * 0.5;
      if (p) { const a = Math.atan2(-(p.x - s.x), -(p.z - s.z)); pilot.rotation.y += Math.atan2(Math.sin(a - pilot.rotation.y), Math.cos(a - pilot.rotation.y)) * k; }
      dive = p ? Math.max(0, Math.min(1, 1 - D.set(p.x - s.x, 0, p.z - s.z).length() / 80)) : 0;
      pilot.rotation.x = -0.2 * dive;
      lamps.position.copy(ship.position); lamps.rotation.set(s.beam > 0.02 ? 0 : ship.rotation.x, 0, s.beam > 0.02 ? 0 : ship.rotation.z);
      u.time.value = t; u.beam.value = s.beam; u.tall.value = Math.max(8, ship.position.y - ground - 0.25); u.wide.value = spot; u.hot.value += ((s.mode === 'lift' ? 1 : Math.min(1, s.held * 2)) - u.hot.value) * k;
    },
    dispose() { root.removeFromParent(); for (const m of [body, pilot, lamps]) m.geometry.dispose(); metal.dispose(); light.dispose(); },
  };
}
