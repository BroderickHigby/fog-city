// How the inside of the 1896 Cliff House looks: every surface, pattern and picture is drawn here in code. shape.mjs
// has the light of day and evening in the corners of the triangles, so no lamp is added to the city.
import * as THREE from 'three';
import { painted } from '../sutro-baths/craft.js';
import { CLIFF } from '../sutro-baths/site.mjs';
import { DOORS, FLOOR } from './plan.mjs';
import { roomsInSteps } from './shape.mjs';

const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const EXPOSURE = 1.22;

/** Oak in a herringbone, with a walnut line. */
const parquet = () => painted(512, 512, (c, W) => {
  const random = seeded(5), n = 8, s = W / n;
  c.fillStyle = '#6b4526'; c.fillRect(0, 0, W, W);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const along = (i + j) % 2;
    for (let k = 0; k < 4; k++) {
      const l = 40 + random() * 13, x = i * s + (along ? 0 : (k * s) / 4), y = j * s + (along ? (k * s) / 4 : 0), w = along ? s : s / 4, h = along ? s / 4 : s;
      c.fillStyle = `hsl(${27 + random() * 5} 48% ${l}%)`; c.fillRect(x + .7, y + .7, w - 1.4, h - 1.4);
      c.strokeStyle = 'rgb(60 32 12 / .16)'; c.lineWidth = 1;
      for (let g = 0; g < 3; g++) { const o = random(); c.beginPath(); if (along) { c.moveTo(x + 2, y + o * h); c.lineTo(x + w - 2, y + o * h + 2); } else { c.moveTo(x + o * w, y + 2); c.lineTo(x + o * w + 2, y + h - 2); } c.stroke(); }
    }
  }
});
/** Paper with a damask flower, light enough to take each room's own color. */
const damask = () => painted(256, 256, (c, W) => {
  c.fillStyle = '#d9d9d9'; c.fillRect(0, 0, W, W);
  const flower = (x, y) => {
    c.save(); c.translate(x, y); c.fillStyle = '#f7f7f7';
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, 1); c.beginPath(); c.moveTo(0, -56); c.bezierCurveTo(24, -36, 26, -14, 4, 4); c.bezierCurveTo(44, -8, 50, 26, 22, 38); c.bezierCurveTo(30, 22, 16, 14, 4, 24); c.lineTo(0, 56); c.closePath(); c.fill();
      c.strokeStyle = '#c2c2c2'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(3, 44); c.bezierCurveTo(46, 50, 56, 14, 40, -18); c.stroke(); c.beginPath(); c.arc(38, -24, 6, 0, 7); c.fill(); c.restore();
    }
    c.fillStyle = '#c8c8c8'; c.beginPath(); c.ellipse(0, -20, 7, 15, 0, 0, 7); c.fill(); c.restore();
  };
  for (const [x, y] of [[64, 64], [192, 192], [192, -64], [192, 320 - 256 - 128], [64, 320]]) flower(x, y);
});
const grain = () => painted(256, 256, (c, W) => {
  const random = seeded(9);
  c.fillStyle = '#d8d0c8'; c.fillRect(0, 0, W, W);
  for (let i = 0; i < 90; i++) { const x = random() * W, w = 1 + random() * 4; c.fillStyle = `rgb(${90 + random() * 60} ${70 + random() * 50} ${50 + random() * 40} / ${.05 + random() * .13})`; for (const o of [0, -W]) { c.beginPath(); c.moveTo(x + o, 0); c.bezierCurveTo(x + o + 9, 80, x + o - 9, 170, x + o, W); c.lineTo(x + o + w, W); c.bezierCurveTo(x + o + w - 9, 170, x + o + w + 9, 80, x + o + w, 0); c.fill(); } }
});
const carpet = () => painted(256, 256, (c, W) => {
  const random = seeded(3);
  c.fillStyle = '#7c1f26'; c.fillRect(0, 0, W, W);
  for (const [x, y] of [[64, 64], [192, 192]]) for (let k = 0; k < 8; k++) { c.save(); c.translate(x, y); c.rotate((k * Math.PI) / 4); c.fillStyle = k % 2 ? '#c79a4b' : '#2f4a45'; c.beginPath(); c.ellipse(0, -30, 9, 24, 0, 0, 7); c.fill(); c.restore(); }
  for (const [x, y] of [[192, 64], [64, 192]]) { c.strokeStyle = '#b98a42'; c.lineWidth = 4; c.strokeRect(x - 26, y - 26, 52, 52); c.fillStyle = '#e2c98f'; c.beginPath(); c.arc(x, y, 9, 0, 7); c.fill(); }
  for (let i = 0; i < 5000; i++) { c.fillStyle = `rgb(${random() > .5 ? '255 230 200' : '20 0 0'} / .07)`; c.fillRect(random() * W, random() * W, 2, 2); }
});

/** Fifteen views of the shore in oils, and a looking glass (the last cell). */
function* paintings() {
  let c;
  const map = painted(2048, 1536, (context) => { c = context; }), W = 2048, H = 1536;
  const w = W / 4, h = H / 4, random = seeded(1896);
  const SKIES = [['#f0c88a', '#7f9fb5'], ['#e8a06a', '#5a5f86'], ['#d6dfe0', '#7fa2b8'], ['#f2d9a8', '#93a9a6'], ['#53607c', '#20283f']], SEAS = ['#3f6f78', '#4d5f7d', '#41727f', '#5b7f7a', '#1c2f45'];
  for (let i = 0; i < 15; i++) {
    const x = (i % 4) * w, y = Math.floor(i / 4) * h, [low, high] = SKIES[i % 5], line = h * (.42 + random() * .16), what = i % 5;
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(x, y);
    const sky = c.createLinearGradient(0, 0, 0, line); sky.addColorStop(0, high); sky.addColorStop(1, low); c.fillStyle = sky; c.fillRect(0, 0, w, line);
    const sx = w * (.2 + random() * .6); const glow = c.createRadialGradient(sx, line - 24, 3, sx, line - 24, 130); glow.addColorStop(0, '#fff3cfdd'); glow.addColorStop(1, '#fff3cf00'); c.fillStyle = glow; c.fillRect(0, 0, w, line);
    for (let k = 0; k < 26; k++) { c.fillStyle = `rgb(255 244 224 / ${.05 + random() * .12})`; c.beginPath(); c.ellipse(random() * w, random() * line * .8, 30 + random() * 80, 5 + random() * 12, 0, 0, 7); c.fill(); }
    c.fillStyle = SEAS[i % 5]; c.fillRect(0, line, w, h);
    for (let k = 0; k < 420; k++) { const t = random(), yy = line + t * t * (h - line); c.fillStyle = random() > .45 ? `rgb(235 240 228 / ${.06 + .3 * t})` : `rgb(10 34 48 / ${.1 + .2 * t})`; c.beginPath(); c.ellipse(random() * w, yy, 8 + 44 * t, .8 + 3 * t, (random() - .5) * .12, 0, 7); c.fill(); }
    const rock = (rx, ry, s) => { c.fillStyle = '#3a322c'; c.beginPath(); c.moveTo(rx - s, ry); for (let k = 0; k <= 8; k++) c.lineTo(rx - s + (2 * s * k) / 8, ry - s * (.25 + .75 * Math.sin((k / 8) * Math.PI)) * (.7 + random() * .5)); c.lineTo(rx + s, ry); c.fill(); c.fillStyle = '#8a7560aa'; c.beginPath(); c.moveTo(rx - s * .3, ry - s * .3); c.lineTo(rx + s * .1, ry - s * .85); c.lineTo(rx + s * .35, ry - s * .2); c.fill(); c.fillStyle = '#f2f4ecbb'; c.fillRect(rx - s * 1.15, ry - 3, s * 2.3, 5); };
    const ship = (px, py, s) => { c.fillStyle = '#2b1e18'; c.beginPath(); c.moveTo(px - s, py - s * .2); c.lineTo(px + s * 1.1, py - s * .26); c.lineTo(px + s * .8, py); c.lineTo(px - s * .8, py); c.fill(); for (const m of [-.5, .1, .62]) { c.fillStyle = '#2b1e18'; c.fillRect(px + m * s - 1, py - s * 1.6, 2, s * 1.4); c.fillStyle = '#efe2c4'; for (const [a, b] of [[.35, .75], [.8, 1.1], [1.15, 1.45]]) { c.beginPath(); c.moveTo(px + m * s - s * .24, py - s * a); c.quadraticCurveTo(px + m * s + s * .1, py - s * (a + b) / 2, px + m * s - s * .18, py - s * b); c.lineTo(px + m * s + s * .18, py - s * b); c.quadraticCurveTo(px + m * s + s * .38, py - s * (a + b) / 2, px + m * s + s * .24, py - s * a); c.fill(); } } };
    if (what === 0) { rock(w * .3, line + 40, 70); rock(w * .55, line + 26, 40); rock(w * .74, line + 48, 54); }
    if (what === 1) { ship(w * .58, line + 34, 82); rock(w * .1, line + 60, 60); }
    if (what === 2) { c.fillStyle = '#5d6b4a'; c.beginPath(); c.moveTo(w, line - 120); c.bezierCurveTo(w * .8, line - 110, w * .72, line - 20, w * .5, line + 8); c.lineTo(w, line + 70); c.fill(); c.fillStyle = '#e8dcc0'; c.fillRect(w * .82, line - 150, 60, 46); c.fillStyle = '#4b5560'; c.beginPath(); c.moveTo(w * .8, line - 150); c.lineTo(w * .88, line - 186); c.lineTo(w * .96, line - 150); c.fill(); rock(w * .25, line + 40, 46); }
    if (what === 3) { c.fillStyle = '#d9c398'; c.beginPath(); c.moveTo(0, h); c.lineTo(0, h * .8); c.quadraticCurveTo(w * .5, h * .72, w, h * .9); c.lineTo(w, h); c.fill(); for (let k = 0; k < 6; k++) { const px = 60 + k * 74 + random() * 20, py = h * .86 + random() * 14; c.fillStyle = ['#2c2a33', '#7a3b3b', '#e9e2d3'][k % 3]; c.fillRect(px, py - 34, 11, 30); c.fillStyle = '#3a2a20'; c.beginPath(); c.arc(px + 5, py - 39, 6, 0, 7); c.fill(); } ship(w * .7, line + 12, 34); }
    if (what === 4) { ship(w * .4, line + 40, 60); c.fillStyle = '#f7efcf'; c.beginPath(); c.arc(w * .74, line * .4, 17, 0, 7); c.fill(); for (let k = 0; k < 24; k++) { c.fillStyle = 'rgb(247 239 207 / .3)'; c.fillRect(w * .74 - 24 + random() * 48, line + k * 8, 10 + random() * 26, 2); } }
    c.fillStyle = 'rgb(70 44 14 / .13)'; c.fillRect(0, 0, w, h); c.restore();
    yield;
  }
  const x = 3 * w, y = 3 * h, glass = c.createLinearGradient(x, y, x + w, y + h); glass.addColorStop(0, '#8e9a98'); glass.addColorStop(.45, '#c8d0ca'); glass.addColorStop(.55, '#aab5b0'); glass.addColorStop(1, '#6f7a78'); c.fillStyle = glass; c.fillRect(x, y, w, h);
  return map;
}

/** Run a generator to its end, at most 5 ms of it in one picture of the game. */
async function between(steps) {
  for (;;) {
    const start = performance.now();
    do { const { value, done } = steps.next(); if (done) return value; } while (performance.now() - start < 5);
    await new Promise((next) => setTimeout(next, 8));
  }
}
function* everything() {
  const maps = {};
  for (const [name, draw] of Object.entries({ floor: parquet, paper: damask, wood: grain, carpet })) { maps[name] = draw(); yield; }
  maps.art = yield* paintings();
  return { ...(yield* roomsInSteps()), maps };
}

/** Paint that carries its own light: by day as drawn, after dark by the lamps. */
function surface(name, night, map = null, more = {}) {
  const material = new THREE.MeshBasicMaterial({ name: 'cliff-inside-' + name, map, vertexColors: true, fog: false, ...more });
  if (map) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8; }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.evening = night;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 lamps; uniform float evening;').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix( color, lamps, evening );');
  };
  material.customProgramCacheKey = () => 'cliff-inside';
  return material;
}

/** Two leaves of the painted street door: the same walnut, pane and gold as the closed panels beside them. */
function doorLeaves() {
  const wood = new THREE.MeshBasicMaterial({ name: 'cliff-door', color: 0x6b3a20 }), dark = new THREE.MeshBasicMaterial({ name: 'cliff-door-line', color: 0x2e1810 }), brass = new THREE.MeshBasicMaterial({ name: 'cliff-door-brass', color: 0xc79a4b });
  return DOORS.flatMap(({ at: [u, v], out: [o], half, height }, door) => [0, 1].map((k) => {
    const leaf = new THREE.Group(), to = k ? -1 : 1, w = half - .015, bar = (m, z, y, d, h, t) => { const b = new THREE.Mesh(new THREE.BoxGeometry(t, h, d), m); b.position.set(0, y, to * z); leaf.add(b); };
    bar(wood, w / 2, height / 2, w, height - .02, .05); bar(dark, w / 2, height * .68, w - .3, height * .5, .058); bar(wood, w / 2, height * .68, .05, height * .5, .066); bar(wood, w / 2, height * .68, w - .3, .05, .066); bar(dark, w / 2, height * .2, w - .3, height * .22, .058); bar(brass, w - .12, 1.05, .035, .34, .15);
    leaf.name = `cliff-door-leaf-${door}-${k}`; leaf.position.set(u + o * .16, FLOOR, v - to * half);
    return { door, node: leaf, turn: (k ? 1 : -1) * -o };
  }));
}

export const cliffHouseLook = {
  leaves: null,
  /** The hotel is drawn with the Baths, not with the city's landmarks. */
  find: (scene) => scene.getObjectByName('Cliff House · 1896') ?? null,
  open() { return this.leaves = doorLeaves(); },
  load: () => between(everything()),
  build({ parts, maps }, { model }) {
    const group = new THREE.Group(), night = { value: 0 };
    group.name = 'cliff-house-inside';
    const materials = [];
    for (const [name, p] of Object.entries(parts)) {
      const shape = new THREE.BufferGeometry();
      shape.setAttribute('position', new THREE.BufferAttribute(p.position, 3)); shape.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
      shape.setAttribute('color', new THREE.BufferAttribute(p.day, 3)); shape.setAttribute('lamps', new THREE.BufferAttribute(p.night, 3));
      const material = name === 'glass' ? new THREE.MeshBasicMaterial({ name: 'cliff-inside-glass', color: 0xdfeef0, transparent: true, opacity: .1, side: THREE.DoubleSide, depthWrite: false }) : surface(name, night, maps[name]);
      if (name !== 'glass') { material.color.setScalar(EXPOSURE); materials.push(material); }
      const mesh = new THREE.Mesh(shape, material);
      mesh.name = 'cliff-inside-' + name; group.add(mesh);
    }
    for (const { node } of this.leaves) group.add(node);
    // The street sees the hotel's own walls and painted panes; from a room one looks out through the real openings.
    const shell = model.getObjectByName('Cliff House rooms'), front = model.getObjectByName('Cliff House closed doors');
    return { group, hidden: front ? [front] : [], update({ night: dark, within }) { night.value = dark; if (shell) shell.visible = !within; } };
  },
  /** Where the inside stands: the hotel's group is a part of the Baths'. */
  stand(group) { group.position.set(CLIFF.x, CLIFF.y, CLIFF.z); group.rotation.set(0, CLIFF.yaw, 0); },
};
