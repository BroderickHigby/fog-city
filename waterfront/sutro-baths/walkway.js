// The open way down from Point Lobos Avenue: planked flights,
// iron pickets under a round handrail, and the lettered gate on the bluff.
import * as T from 'three';
import { painted } from './craft.js';
import { GATE, SIGNS } from './signs.mjs';
import { scriptSign } from './signs.js';
import { STEPS, Y } from './site.mjs';
import { drawPlanks } from './timber.mjs';

const leaf=0x5c735a, dark=0x24382b, cream=0xd9caa5, bronze=0xa9793c, stone=0x857c6d, rail=0x74432f;
// Corners of the ramp line through the middle of every tread: [z, height].
const LINE = [[55, 0]];
for (let i = 0; i < 7; i++) {
  const z = 55 + i * 6.8, h = (i + 1) * 2.8;
  LINE.push([z + 5.2, h]);
  if (i < 6) LINE.push([z + 6.8, h]);
}
LINE.push([119, 29.8 - Y], [131, 28.96 - Y], [132, 28.8 - Y]);

function planks(root) {
  const map = painted(1024, 1024, drawPlanks);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  const xyz = [], uv = [], color = [], index = [];
  const across = [17.1, 18.1, 19.2, 20.8, 21.9, 22.9], worn = [.66, .84, 1.16, 1.16, .84, .66];
  // One strip of boards from edge (y0, z0) to (y1, z1), v in sixteenths of the map.
  function strip(y0, z0, y1, z1, v0, v1, shift, tone0, tone1) {
    const n = xyz.length / 3;
    for (const [y, z, v, tone] of [[y0, z0, v0, tone0], [y1, z1, v1, tone1]])
      for (const [i, x] of across.entries()) {
        xyz.push(x, y, z); uv.push(x / 4 + shift, v / 16);
        const c = worn[i] * tone; color.push(c, c * .99, c * .97);
      }
    for (let i = 0; i < 5; i++) index.push(n + i, n + i + 6, n + i + 1, n + i + 1, n + i + 6, n + i + 7);
  }
  for (const [i, [a, b, top]] of STEPS.entries()) {
    const y = top - Y, before = i ? STEPS[i - 1][2] - Y : 0, shift = (i * .37) % 1, row = (i * 7) % 16;
    const fresh = .9 + .16 * ((i * 5) % 7) / 6;
    if (b - a < .5) strip(y, a - .025, y, b, row + .03, row + .97, shift, 1.12 * fresh, .62 * fresh);
    else strip(y, a - .025, y, b, 0, (b - a) * 4, shift, fresh, fresh);
    if (y > before) strip(before, a, y - .03, a, row + 3.05, row + 3.95, shift + .4, .3, .46);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  g.setIndex(index); g.computeVertexNormals();
  const deck = new T.Mesh(g, new T.MeshStandardMaterial({ map, vertexColors: true, roughness: .86, side: T.DoubleSide }));
  deck.name = 'Sutro · walkway';
  deck.receiveShadow = true;
  root.add(deck);
}

function railing(k, x, low) {
  const { box, beam, rod, globe, stud, pipe, taper } = k;
  for (let i = 1; i < LINE.length; i++) {
    const [z0, h0] = LINE[i - 1], [z1, h1] = LINE[i], long = z1 - z0;
    beam(leaf, [x, h0 - .02, z0], [x, h1 - .02, z1], .2, .46);
    beam(dark, [x, h0 + .235, z0], [x, h1 + .235, z1], .25, .05);
    pipe(rail, [x, h0 + 1.1, z0], [x, h1 + 1.1, z1], .046);
    pipe(dark, [x, h0 + .92, z0], [x, h1 + .92, z1], .015);
    const bays = Math.max(1, Math.round(long / 2.6)), each = low ? .32 : .16;
    for (let j = 0; j < bays; j++) {
      const t = j / bays, z = z0 + long * t, y = h0 + (h1 - h0) * t;
      box(leaf, x, y + .62, z, .11, 1.14, .11);
      taper(leaf, x, y + .33, z, .19, .16, .19, 8, .7);
      box(dark, x, y + 1.17, z, .15, .05, .15);
      taper(leaf, x, y + 1.24, z, .13, .1, .13, 8, .35);
    }
    for (let s = each / 2; s < long; s += each) {
      const y = h0 + (h1 - h0) * s / long;
      stud(dark, x, y + .58, z0 + s, .017, .69, .017);
    }
    if (i % 2 || i > LINE.length - 2) continue;
    // A lantern at the foot of each flight.
    rod(dark, x, h1 + 1.72, z1, .03, 1.1);
    taper(bronze, x, h1 + 2.26, z1, .2, .08, .2, 12, .6);
    globe(null, x, h1 + 2.44, z1, .165);
    taper(dark, x, h1 + 2.62, z1, .2, .08, .2, 12, .2);
  }
}

function gatePost(k, x, base) {
  const { box, rod, globe, stud, taper } = k, z = GATE.z, at = (c, y, w, h) => box(c, x, base + y, z, w, h, w);
  at(stone, .28, GATE.cap, .62); at(0x9b9180, .63, 1.5, .1); at(cream, .74, 1.42, .12);
  at(leaf, 2.65, 1.12, 3.9);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0x687f64, x + sx * .55, base + 2.62, z + sz * .55, .2, 3.7, .2);
  // Two raised panels on every face, the narrow one above.
  for (const [mid, tall] of [[1.95, 1.9], [3.72, 1.05]]) for (const s of [-1, 1]) {
    box(0x4a5f4a, x, base + mid, z + s * .57, .66, tall, .04); box(0x687f64, x, base + mid, z + s * .585, .48, tall - .2, .05);
    box(0x4a5f4a, x + s * .57, base + mid, z, .04, tall, .66); box(0x687f64, x + s * .585, base + mid, z, .05, tall - .2, .48);
  }
  at(cream, 4.52, 1.38, .1); at(leaf, 4.85, 1.2, .6);
  at(cream, 5.2, 1.4, .1); at(cream, 5.36, 1.54, .1); at(0xc9b88f, 5.46, GATE.cap, .1);
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {
    stud(cream, x + i * .2, base + 5.28, z + s * .68, .1, .09, .09); stud(cream, x + s * .68, base + 5.28, z + i * .2, .09, .09, .1);
  }
  taper(leaf, x, base + 5.68, z, 1.4, .34, 1.4, 4, .34);
  rod(bronze, x, base + 5.92, z, .15, .16); taper(bronze, x, base + 6.02, z, .5, .1, .5, 20, .8);
  globe(null, x, base + 6.43, z, .4);
  taper(bronze, x, base + 6.84, z, .26, .08, .26, 16, .4); rod(bronze, x, base + 6.96, z, .018, .2);
}

function gate(root, k) {
  const { box, beam, globe, stud, taper } = k;
  const base = STEPS.find(([a, b]) => a <= GATE.z && b >= GATE.z)[2] - Y, half = GATE.half - GATE.cap / 2;
  for (const s of [-1, 1]) gatePost(k, GATE.x + s * GATE.half, base);
  // A hood as deep as the posts, so that no post stands before a letter.
  box(leaf, GATE.x, base + 4.7, GATE.z, 2 * half, 1.5, 1.5);
  for (const [y, d, c] of [[3.92, 1.6, cream], [5.48, 1.6, cream], [5.57, 1.72, 0xc9b88f]]) box(c, GATE.x, base + y, GATE.z, 2 * half, .09, d);
  const arc = t => [GATE.x + half * t, base + 5.66 + .62 * (1 - t * t), GATE.z];
  for (let i = -8; i < 8; i++) {
    beam(leaf, arc(i / 8), arc((i + 1) / 8), .12, .14);
    const [x, y] = arc((i + .5) / 8), h = y - base - 5.6;
    stud(dark, x, base + 5.6 + h / 2, GATE.z, .03, h, .03);
  }
  taper(bronze, GATE.x, base + 6.42, GATE.z, .22, .22, .22, 12, .5); globe(bronze, GATE.x, base + 6.58, GATE.z, .1);
  for (const s of [-1, 1]) for (const d of [-.6, .6]) {
    const x = GATE.x + s * half;
    let last = [x, base + 3.1, GATE.z + d];
    for (let i = 1; i <= 5; i++) {
      const a = i * Math.PI / 10, p = [x - s * .8 * (1 - Math.cos(a)), base + 3.1 + .8 * Math.sin(a), GATE.z + d];
      beam(leaf, last, p, .09); last = p;
    }
  }
  for (const s of SIGNS) if (s.gate) scriptSign(root, s.text, s.x, base + 4.7, s.z, s.w, s.h, s.angle, s);
}

export function buildWalkway(root, k, low) {
  planks(root);
  for (const [a, b, top] of STEPS) {
    const y = top - Y, z = (a + b) / 2;
    k.box(0x77695a, 20, y - 5.13, z, 5.9, 10, b - a);
    k.box(0x4a392a, 20, y - .07, z, 6, .1, b - a);
  }
  for (const s of [-1, 1]) railing(k, 20 + 2.88 * s, low);
  gate(root, k);
}
