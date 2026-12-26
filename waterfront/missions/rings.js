// Where a mission starts, in the street: a ring that turns in the mission's color, a column of light that shows from blocks away, and the
// mission's icon over it. No words: the start card says the rest once the player drives in.
//
// One place costs three draws and only near the player: further off the ring is left out (nobody can see it), beyond FAR_M all of it.
import * as T from 'three';
import { AIR_LITE } from '../air-perf/lite.js';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';
import { ICONS } from './icons.mjs';

const COLUMN_H = 80, FAR_M = 2200, RING_M = 420;
/** The icon over the ring: so high (m), and so big on the screen from near and from far (m, a part of the distance). */
const SIGN = Object.freeze({ up: 5.2, least: 2.6, most: 46, part: 0.052 });

/** The ring: four thick arcs with gaps, so that it can be seen to turn. The inner edge is a car's length from the middle. */
function ringGeometry() {
  const arcs = [];
  for (let i = 0; i < 4; i++) arcs.push([(i * Math.PI) / 2 + 0.14, Math.PI / 2 - 0.28]);
  const at = [], index = [];
  for (const [from, wide] of arcs) {
    const n = 12, first = at.length / 3;
    for (let k = 0; k <= n; k++) {
      const a = from + (wide * k) / n, s = Math.sin(a), c = Math.cos(a);
      at.push(s * 4.3, 0, c * 4.3, s * 5.3, 0, c * 5.3);
      if (k) { const j = first + k * 2; index.push(j - 2, j - 1, j, j, j - 1, j + 1); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  return g;
}
/** The icon on a disc in the mission's color, with a dark rim: it reads against the sky and against a wall. */
function signTexture(row) {
  const c = document.createElement('canvas'), px = 256;
  c.width = c.height = px;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(px / 2, px / 2, 122, 0, Math.PI * 2); g.fillStyle = '#10151b'; g.fill();
  g.beginPath(); g.arc(px / 2, px / 2, 108, 0, Math.PI * 2); g.fillStyle = row.color; g.fill();
  g.translate(px / 2, px / 2); g.scale(6, 6); g.translate(-12, -12);
  g.fillStyle = '#10151b'; g.fill(new Path2D(ICONS[row.icon] ?? ICONS.getaway), 'evenodd');
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

/** `ground(x, z)`: the height of the drawn street. */
export function createRings(scene, ground) {
  const root = new T.Group(), rings = new Map(), beams = beamGeometry(COLUMN_H, 1.8), flat = ringGeometry(), signs = new Map();
  root.name = 'missions';
  scene.add(root);
  let clock = 0, shown = 0;
  /** (made when it first comes near: a mission nobody goes to costs nothing) */
  function make(p) {
    const g = new T.Group(), color = p.row.color;
    if (!signs.has(p.id)) signs.set(p.id, signTexture(p.row));
    const beam = createBeam(beams, color);
    const ring = new T.Mesh(flat, new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, forceSinglePass: AIR_LITE }));
    const sign = new T.Sprite(new T.SpriteMaterial({ map: signs.get(p.id), transparent: true, depthWrite: false, fog: false }));
    ring.position.y = 0.14; ring.renderOrder = 5; sign.center.set(0.5, 0); sign.renderOrder = 6;
    beam.frustumCulled = ring.frustumCulled = AIR_LITE;
    g.position.set(p.x, ground(p.x, p.z), p.z);
    g.name = 'mission:' + p.id + ':' + p.spot;
    g.add(beam, ring, sign); root.add(g);
    const made = { g, beam, ring, sign };
    rings.set(p, made);
    return made;
  }
  return {
    /** Each frame. `spots`: [{ id, spot, x, z, row }], the same objects every time; `eye`: the camera; `hidden`: none now. */
    frame(dt, spots, eye, hidden = false) {
      clock += dt; shown = 0;
      root.visible = !hidden;
      if (hidden) return;
      for (const p of spots) {
        const d = Math.hypot(p.x - eye.x, p.z - eye.z);
        let r = rings.get(p);
        if (d > FAR_M) { if (r) r.g.visible = false; continue; }
        r ??= make(p);
        r.g.visible = true; shown++;
        const far = Math.hypot(d, eye.y - r.g.position.y);
        updateBeam(r.beam, far, { opacity: 0.85 });
        r.ring.visible = d < RING_M;
        if (r.ring.visible) { r.ring.rotation.y = clock * 0.9; const k = 1 + 0.04 * Math.sin(clock * 3.4); r.ring.scale.set(k, 1, k); r.ring.material.opacity = 0.75 + 0.25 * Math.sin(clock * 3.4); }
        const size = Math.max(SIGN.least, Math.min(SIGN.most, far * SIGN.part));
        r.sign.scale.set(size, size, 1);
        r.sign.position.y = SIGN.up + Math.min(34, d * 0.02) + 0.25 * Math.sin(clock * 2.1);
      }
      // (a mission that is not open any more: its ring goes)
      for (const [p, r] of rings) if (r.g.visible && !spots.includes(p)) r.g.visible = false;
    },
    info: () => ({ made: rings.size, shown }),
    root,
  };
}
