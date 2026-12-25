// How the inside of Grace Cathedral looks: glass, murals and floors are drawn here in code, and all of it is our own.
// shape.mjs has the light.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { painted } from '../sutro-baths/craft.js';
import { between, drawParts } from '../interiors/drawn.js';
import { cutOpening, cutRoom } from '../interiors/opening.js';
import { DOOR, FLOOR, LABYRINTH, labyrinthPath } from './plan.mjs';
import { roomsInSteps } from './shape.mjs';

const EXPOSURE = 1.3;
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const speckle = (c, W, H, random, n, tones, size = 2) => { for (let i = 0; i < n; i++) { c.fillStyle = tones[Math.floor(random() * tones.length)]; c.fillRect(random() * W, random() * H, size, size); } };

/** Big blocks of cast stone, 3.6 m of wall. */
const stone = () => painted(512, 512, (c, W) => {
  const random = seeded(29), h = W / 6; c.fillStyle = '#d8d1c3'; c.fillRect(0, 0, W, W);
  for (let j = 0; j < 6; j++) for (let i = 0; i < 3; i++) { const w = W / 3, x = i * w + (j % 2 ? w / 2 : 0), tone = `hsl(${36 + random() * 8} ${12 + random() * 6}% ${80 + random() * 7}%)`; for (const o of [0, -W]) { c.fillStyle = tone; c.fillRect(x + o + 1, j * h + 1, w - 2, h - 2); } }
  speckle(c, W, W, random, 9000, ['rgb(96 84 66 / .08)', 'rgb(255 252 244 / .15)', 'rgb(120 112 100 / .08)']);
});
const TILE = '#cbbfa9';
/** Limestone squares, 3 m of floor. */
const floor = () => painted(512, 512, (c, W) => {
  const random = seeded(17), s = W / 4; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = `hsl(${36 + random() * 6} ${20 + random() * 8}% ${70 + random() * 7}%)`; c.fillRect(i * s, j * s, s, s); }
  speckle(c, W, W, random, 6000, ['rgb(80 66 46 / .1)', 'rgb(255 250 236 / .14)']); c.strokeStyle = 'rgb(96 82 62 / .5)'; c.lineWidth = 1.4; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) c.strokeRect(i * s, j * s, s, s);
});
const oak = () => painted(256, 256, (c, W) => { const random = seeded(5); c.fillStyle = '#f0e4d2'; c.fillRect(0, 0, W, W); for (let k = 0; k < 240; k++) { c.strokeStyle = `rgb(${random() > .4 ? '96 60 30' : '255 240 214'} / ${.05 + random() * .12})`; c.lineWidth = .6 + random() * 1.8; const y = random() * W; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(W * .3, y + random() * 8 - 4, W * .7, y + random() * 8 - 4, W, y); c.stroke(); } });
/** The labyrinth: the path in pale stone, the lines between in dark. 11 m of floor. */
const labyrinth = () => painted(1024, 1024, (c, W) => {
  const random = seeded(12), m = W / 11, { at: [u, v], r, hub, rings } = LABYRINTH, wide = (r - hub) / rings, O = W / 2; c.fillStyle = TILE; c.fillRect(0, 0, W, W);
  c.strokeStyle = 'rgb(96 82 62 / .45)'; c.lineWidth = 1.4; for (let k = 0; k <= 11 / .75; k++) { const q = k * .75 * m; c.strokeRect(q, -2, .01, W + 4); c.strokeRect(-2, q, W + 4, .01); }
  c.fillStyle = '#3d4653'; c.beginPath(); c.arc(O, O, (r + .08) * m, 0, 7); c.fill(); for (let k = 0; k < 112; k++) { const a = (k / 112) * 6.2832; c.beginPath(); c.arc(O + (r + .06) * m * Math.cos(a), O + (r + .06) * m * Math.sin(a), .1 * m, 0, 7); c.fill(); }
  c.strokeStyle = '#e4dac6'; c.lineWidth = wide * .74 * m; c.lineJoin = 'round'; c.lineCap = 'butt'; c.beginPath(); labyrinthPath().forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](O + (x - u) * m, O - (y - v) * m)); c.lineTo(O, O); c.stroke();
  c.fillStyle = '#3d4653'; c.beginPath(); c.arc(O, O, (hub - .02) * m, 0, 7); c.fill(); c.fillStyle = '#e4dac6'; for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.2832 + Math.PI / 2; c.beginPath(); c.arc(O + .7 * m * Math.cos(a), O + .7 * m * Math.sin(a), .33 * m, 0, 7); c.fill(); } c.beginPath(); c.arc(O, O, .56 * m, 0, 7); c.fill(); c.lineWidth = wide * .74 * m; c.beginPath(); c.moveTo(O - wide * .3 * m, O + .4 * m); c.lineTo(O - wide * .3 * m, O + (hub + .1) * m); c.stroke();
  speckle(c, W, W, random, 9000, ['rgb(80 66 46 / .1)', 'rgb(255 250 236 / .1)']);
});

const JEWEL = ['#1533a8', '#2452d6', '#0f2478', '#b3152a', '#d62a3a', '#3b1f86', '#e0a01e', '#1d8a5a', '#3f86e8'];
const pick = (random, list) => list[Math.floor(random() * list.length)];
/** Pieces of glass that fill the picture, with lead between them. */
function mosaic(c, x, y, w, h, size, random, tones) {
  const nx = Math.max(1, Math.round(w / size)), ny = Math.max(1, Math.round(h / size)), dots = Array.from({ length: (nx + 1) * (ny + 1) }, (_, k) => { const i = k % (nx + 1), j = Math.floor(k / (nx + 1)); return [x + (w * (i + (i && i < nx ? (random() - .5) * .7 : 0))) / nx, y + (h * (j + (j && j < ny ? (random() - .5) * .7 : 0))) / ny]; });
  c.lineWidth = Math.max(1.2, size * .07); c.strokeStyle = '#0a0a12';
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, q = [dots[a], dots[a + 1], dots[a + nx + 2], dots[a + nx + 1]], cut = random() > .5; for (const t of cut ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) { c.fillStyle = pick(random, tones); c.beginPath(); t.forEach((k, n) => c[n ? 'lineTo' : 'moveTo'](...q[k])); c.closePath(); c.fill(); c.stroke(); } }
}
/** Eight tall windows, 256 x 2048 each: a border of beads, round pictures one over the other in blue. */
function* panes() {
  let c; const map = painted(2048, 2048, (context) => { c = context; }), random = seeded(1928), W = 256, H = 2048;
  for (let i = 0; i < 8; i++) {
    c.save(); c.translate(i * W, 0); c.beginPath(); c.rect(0, 0, W, H); c.clip(); const warm = i % 3 === 1, ground = warm ? ['#b3152a', '#8d1230', '#d62a3a', '#3b1f86', '#e0641e'] : ['#1533a8', '#2452d6', '#0f2478', '#1b46c4', '#3f86e8', '#3b1f86'];
    mosaic(c, 0, 0, W, H, 40, random, ground); yield;
    for (const x of [0, W - 26]) for (let y = 0; y < H; y += 26) { c.fillStyle = (y / 26) % 2 ? (warm ? '#2452d6' : '#d62a3a') : '#e8b23a'; c.fillRect(x, y, 26, 26); c.strokeRect(x, y, 26, 26); }
    for (let k = 0; k < 8; k++) {
      const x = W / 2, y = H - 130 - k * 254, R = 92; c.fillStyle = '#e8b23a'; c.beginPath(); c.arc(x, y, R + 12, 0, 7); c.fill(); c.stroke(); c.save(); c.beginPath(); c.arc(x, y, R, 0, 7); c.clip(); mosaic(c, x - R, y - R, 2 * R, 2 * R, 34, random, warm ? ['#2452d6', '#3f86e8', '#1533a8'] : ['#a01328', '#b3152a', '#7d1030']);
      emblem(c, (i * 3 + k * 5) % 9, x, y, R); c.restore(); c.lineWidth = 5; c.strokeStyle = '#0a0a12'; c.beginPath(); c.arc(x, y, R, 0, 7); c.stroke(); c.lineWidth = 2.6;
      if (k < 7) { const q = y - 127; c.fillStyle = '#f2ead2'; for (let j = 0; j < 4; j++) { const a = (j / 4) * 6.2832 + .785; c.beginPath(); c.ellipse(x + 19 * Math.cos(a), q + 19 * Math.sin(a), 19, 11, a, 0, 7); c.fill(); c.stroke(); } c.fillStyle = '#d62a3a'; c.beginPath(); c.arc(x, q, 9, 0, 7); c.fill(); c.stroke(); }
    }
    c.restore(); yield;
  }
  return map;
}
/** A small picture in a round of glass: dove, ship, sun, tree, star, figure with raised arms, hills, lamp, wheat. */
function emblem(c, kind, x, y, R) {
  const s = R / 92, fill = (tone, path) => { c.fillStyle = tone; c.beginPath(); path(); c.fill(); c.stroke(); }, poly = (tone, pts) => fill(tone, () => { pts.forEach(([a, b], k) => c[k ? 'lineTo' : 'moveTo'](x + a * s, y + b * s)); c.closePath(); }), oval = (tone, a, b, p, q, t = 0) => fill(tone, () => c.ellipse(x + a * s, y + b * s, p * s, q * s, t, 0, 7));
  c.lineWidth = 3 * s; c.strokeStyle = '#0a0a12';
  if (kind === 0) { poly('#f7f4ea', [[-60, 8], [-10, -8], [-24, -62], [30, -12], [58, -16], [40, 14], [0, 34], [-44, 26]]); oval('#e8b23a', 62, -12, 8, 5); }
  else if (kind === 1) { poly('#f2ead2', [[-4, -66], [-4, 18], [-54, 18]]); poly('#e8b23a', [[4, -50], [4, 18], [48, 18]]); poly('#7a4a24', [[-62, 26], [62, 26], [40, 56], [-42, 56]]); poly('#3f86e8', [[-92, 58], [-40, 50], [0, 60], [46, 50], [92, 58], [92, 92], [-92, 92]]); }
  else if (kind === 2) { for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.2832, b = a + .2; poly('#e8b23a', [[34 * Math.cos(a - .2), 34 * Math.sin(a - .2)], [78 * Math.cos(a), 78 * Math.sin(a)], [34 * Math.cos(b), 34 * Math.sin(b)]]); } oval('#ffdf7a', 0, 0, 34, 34); }
  else if (kind === 3) { poly('#7a4a24', [[-8, 78], [8, 78], [5, 0], [-5, 0]]); for (const [a, b, r] of [[-34, 0, 26], [34, 0, 26], [0, -34, 32], [-20, -30, 22], [22, -28, 22]]) oval('#2fa565', a, b, r, r * .85); for (const [a, b] of [[-34, 2], [30, -4], [0, -38], [14, -14], [-14, -12]]) oval('#d62a3a', a, b, 7, 7); }
  else if (kind === 4) { const p = []; for (let k = 0; k < 16; k++) { const r = k % 2 ? 24 : 72, a = (k / 16) * 6.2832 - 1.5708; p.push([r * Math.cos(a), r * Math.sin(a)]); } poly('#fff3c4', p); }
  else if (kind === 5) { for (const q of [-1, 1]) poly('#f2ead2', [[q * 12, -16], [q * 52, -62], [q * 62, -52], [q * 24, 10]]); poly(['#1d8a5a', '#e0a01e'][Math.round(x) % 2], [[-22, -20], [22, -20], [40, 84], [-40, 84]]); oval('#e8b23a', 0, -42, 28, 28); oval('#c98f62', 0, -40, 17, 20); }
  else if (kind === 6) { poly('#1d8a5a', [[-92, 40], [-40, -10], [6, 30], [50, -26], [92, 24], [92, 92], [-92, 92]]); for (const [a, b] of [[-34, 6], [-14, 18], [40, -2], [58, 8]]) poly('#f2ead2', [[a - 9, b + 20], [a - 9, b], [a, b - 11], [a + 9, b], [a + 9, b + 20]]); oval('#ffdf7a', 0, -48, 18, 18); }
  else if (kind === 7) { poly('#e8b23a', [[-24, 58], [24, 58], [14, 20], [-14, 20]]); poly('#ffdf7a', [[0, -66], [20, -14], [10, 16], [-10, 16], [-20, -14]]); poly('#e0641e', [[0, -34], [10, -4], [0, 14], [-10, -4]]); }
  else { for (const q of [-30, 0, 30]) { poly('#e8b23a', [[q - 3, 78], [q + 3, 78], [q * .8 + 3, -20], [q * .8 - 3, -20]]); for (let k = 0; k < 5; k++) for (const e of [-1, 1]) oval('#ffdf7a', q * .8 + e * 9, -14 - k * 13, 5, 10, e * .6); } }
}
/** The rose over the doors: twelve circles round a sun. */
const rose = () => painted(1024, 1024, (c, W) => {
  const random = seeded(1964), O = W / 2; mosaic(c, 0, 0, W, W, 42, random, ['#1533a8', '#2452d6', '#0f2478', '#3b1f86', '#1b46c4']); c.lineWidth = 9; c.strokeStyle = '#0a0a12';
  const round = (x, y, r, tones, size) => { c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.clip(); mosaic(c, x - r, y - r, 2 * r, 2 * r, size, random, tones); c.restore(); c.lineWidth = 9; c.strokeStyle = '#0a0a12'; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); };
  for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.2832, p = [O + 392 * Math.cos(a), O + 392 * Math.sin(a)]; round(...p, 98, k % 2 ? ['#b3152a', '#d62a3a', '#8d1230'] : ['#e0a01e', '#e8b23a', '#e0641e'], 32); emblem(c, k % 9, ...p, 74); const b = a + .2618; round(O + 250 * Math.cos(b), O + 250 * Math.sin(b), 44, ['#1d8a5a', '#2fa565', '#3f86e8'], 22); }
  round(O, O, 176, ['#b3152a', '#d62a3a', '#e0641e'], 34); emblem(c, 2, O, O, 178); for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.2832 + .2618; c.lineWidth = 14; c.beginPath(); c.moveTo(O + 176 * Math.cos(a), O + 176 * Math.sin(a)); c.lineTo(O + 500 * Math.cos(a), O + 500 * Math.sin(a)); c.stroke(); }
});

/** Sixteen cells of 512 x 384: murals of the city, hangings, the carpet, what hangs in the chapels. */
function* pictures() {
  let c; const map = painted(2048, 1536, (context) => { c = context; }), w = 512, h = 384, random = seeded(1906);
  const cell = (i, draw) => { c.save(); c.beginPath(); c.rect((i % 4) * w, Math.floor(i / 4) * h, w, h); c.clip(); c.translate((i % 4) * w, Math.floor(i / 4) * h); c.lineCap = c.lineJoin = 'round'; draw(); c.restore(); };
  const fade = (stops, y0 = 0, y1 = h) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((t, i) => g.addColorStop(i / (stops.length - 1), t)); c.fillStyle = g; c.fillRect(0, y0, w, y1 - y0); };
  const oval = (x, y, a, b, t = 0) => { c.beginPath(); c.ellipse(x, y, a, b, t, 0, 7); c.fill(); }, shape = (tone, pts) => { c.fillStyle = tone; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.fill(); }, line = (tone, wide, pts) => { c.strokeStyle = tone; c.lineWidth = wide; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.stroke(); };
  const wall = () => { speckle(c, w, h, random, 5200, ['rgb(255 244 214 / .11)', 'rgb(70 44 20 / .1)'], 3); for (let k = 0; k < 5; k++) line('rgb(70 44 20 / .16)', 1, [[random() * w, random() * h], [random() * w, random() * h]].map(([x, y], i, all) => (i ? [all[0][0] + (x - 256) * .16, all[0][1] + (y - 190) * .2] : [x, y]))); }; // (paint on plaster)
  const SKIN = ['#8a5a3a', '#c99368', '#e3b88e', '#6b432a', '#b57d52'], CLOTH = ['#a33a2c', '#2f5a86', '#c08a2c', '#4f7a4a', '#6d4a7e', '#d9c79e'];
  /** A standing figure in a long coat, from its feet. */
  const person = (x, y, s, k, arm = 0) => { const coat = CLOTH[k % 6]; shape(coat, [[x - 13 * s, y - 62 * s], [x + 13 * s, y - 62 * s], [x + 20 * s, y], [x - 20 * s, y]]); shape('rgb(0 0 0 / .14)', [[x + 2 * s, y - 62 * s], [x + 13 * s, y - 62 * s], [x + 20 * s, y], [x + 5 * s, y]]); line(coat, 9 * s, [[x + 10 * s, y - 56 * s], [x + (18 + arm * 6) * s, y - (36 + arm * 34) * s]]); line(coat, 9 * s, [[x - 10 * s, y - 56 * s], [x - 17 * s, y - 34 * s]]); c.fillStyle = SKIN[(k * 3) % 5]; oval(x, y - 75 * s, 10 * s, 12 * s); c.fillStyle = ['#2b1c12', '#5a3a1e', '#1d1a1a', '#8a8074'][k % 4]; c.beginPath(); c.ellipse(x, y - 79 * s, 11 * s, 10 * s, 0, Math.PI, 6.2832); c.fill(); };
  const water = (y0, tones, foam) => { fade(tones, y0, h); for (let k = 0; k < 46; k++) { const x = random() * w, y = y0 + random() * (h - y0); line(foam, 1.6, [[x, y], [x + 14 + random() * 26, y - 1]]); } };
  const hills = (tone, y, high) => shape(tone, [[0, y], [60, y - high * .6], [130, y - high * .9], [210, y - high * .5], [300, y - high], [390, y - high * .6], [460, y - high * .8], [w, y - high * .4], [w, y + 40], [0, y + 40]]);
  cell(0, () => { fade(['#7e9fb4', '#d9c9a2', '#e9d9b0'], 0, 220); hills('#7d8a5c', 214, 70); water(210, ['#5d8a94', '#2f5a6b'], 'rgb(240 236 214 / .4)'); for (const [x, y, s] of [[150, 280, 1.3], [370, 246, .8], [286, 232, .5]]) { shape('#5b3a22', [[x - 60 * s, y - 16 * s], [x + 66 * s, y - 20 * s], [x + 48 * s, y + 12 * s], [x - 46 * s, y + 12 * s]]); for (const [m, a, b] of [[-30, 84, 44], [6, 104, 52], [40, 80, 40]]) { line('#4a2f1c', 3 * s, [[x + m * s, y - 16 * s], [x + m * s, y - a * s]]); for (const t of [0, 1]) shape(t ? '#efe4c6' : '#e2d3ac', [[x + (m - 17) * s, y - (a - 6 - t * b * .6) * s], [x + (m + 17) * s, y - (a - 6 - t * b * .6) * s], [x + (m + 20) * s, y - (a - 6 - (t + 1) * b * .55) * s + 18 * s], [x + (m - 14) * s, y - (a - 6 - (t + 1) * b * .55) * s + 18 * s]]); } } wall(); });
  cell(1, () => { fade(['#c98f5e', '#ecd2a0', '#f3e4bf'], 0, 240); hills('#8d7a52', 250, 90); for (let k = 0; k < 74; k++) { const x = random() * w, y = 196 + random() * 150, s = .5 + (y - 180) / 160, a = 13 * s, b = (18 + random() * 20) * s; shape(['#d9c39a', '#b98c6a', '#a9b0a0', '#c9a24e', '#e8dcc0'][k % 5], [[x - a, y], [x - a, y - b], [x + a, y - b], [x + a, y]]); shape('#7a4a34', [[x - a - 2, y - b], [x, y - b - 9 * s], [x + a + 2, y - b]]); c.fillStyle = '#4a3a2c'; for (const q of [-.5, .3]) c.fillRect(x + a * q, y - b * .7, 3 * s, 6 * s); } shape('#efe6d0', [[214, 206], [214, 96], [236, 96], [236, 150], [276, 150], [276, 96], [298, 96], [298, 206]]); shape('#d6c9aa', [[236, 150], [256, 118], [276, 150]]); c.fillStyle = '#2f5a86'; oval(256, 162, 11, 11); line('#8a6a3c', 3, [[256, 118], [256, 70]]); wall(); }); yield;
  cell(2, () => { fade(['#9fb6b4', '#e6d9b4'], 0, 180); water(150, ['#6f9a9c', '#3f6f78'], 'rgb(240 236 214 / .4)'); for (const [x, s] of [[90, 1], [420, .9]]) { shape('#2f5a86', [[x - 70 * s, 190], [x + 74 * s, 184], [x + 52 * s, 220], [x - 50 * s, 220]]); line('#4a2f1c', 4, [[x, 190], [x, 90]]); shape('#c0603a', [[x + 4, 96], [x + 52 * s, 172], [x + 4, 176]]); } shape('#8a6a48', [[0, 300], [w, 286], [w, h], [0, h]]); for (let k = 0; k < 14; k++) line('#6d5236', 2, [[k * 40, 296], [k * 44 - 20, h]]); [[70, 5], [150, 0], [236, 1], [330, 4], [430, 3]].forEach(([x, k], i) => { person(x, 372, 1.45, k, i % 2); }); for (const x of [112, 286, 384]) { shape('#7a5a34', [[x - 24, 372], [x - 28, 344], [x + 28, 344], [x + 24, 372]]); c.fillStyle = '#b9c7c9'; for (let k = 0; k < 6; k++) oval(x - 18 + k * 7, 342 - (k % 2) * 4, 9, 4, .3); } wall(); });
  cell(3, () => { fade(['#22335c', '#51507a', '#b0785a'], 0, 260); c.fillStyle = '#f6e7b4'; for (let k = 0; k < 40; k++) oval(random() * w, random() * 150, 1.6, 1.6); shape('#4a4a3c', [[0, 262], [w, 240], [w, h], [0, h]]); for (let r = 0; r < 2; r++) for (let k = 0; k < 9 - r; k++) { const x = 34 + k * 56 + r * 28, y = 318 + r * 58, s = 1 + r * .35; person(x, y, s, k * 2 + r, 1); const lx = x + 24 * s, ly = y - 74 * s; c.fillStyle = 'rgb(255 214 120 / .24)'; oval(lx, ly, 22 * s, 22 * s); c.fillStyle = '#ffdc84'; oval(lx, ly, 7 * s, 9 * s); } wall(); }); yield;
  cell(4, () => { fade(['#d9a878', '#efdcb2'], 0, 240); hills('#8a7a5a', 236, 60); water(232, ['#5f8c92', '#355f6b'], 'rgb(240 236 214 / .4)'); for (const x of [140, 380]) { shape('#b5442c', [[x - 14, 262], [x - 9, 50], [x + 9, 50], [x + 14, 262]]); c.fillStyle = '#e9cfa0'; for (let k = 0; k < 4; k++) c.fillRect(x - 5, 66 + k * 44, 10, 28); } line('#b5442c', 7, [[0, 206], [196, 206]]); line('#b5442c', 7, [[322, 206], [w, 206]]); c.strokeStyle = '#8d3322'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 130); c.quadraticCurveTo(80, 116, 140, 52); c.quadraticCurveTo(260, 236, 380, 52); c.quadraticCurveTo(440, 116, w, 130); c.stroke(); for (let k = 0; k < 9; k++) line('#8d3322', 1.6, [[k * 24, 206], [k * 24, 134 - Math.max(0, k - 2) * 12]]); shape('#8a6a48', [[0, 330], [w, 318], [w, h], [0, h]]); [[60, 0], [130, 2], [330, 3], [440, 1]].forEach(([x, k], i) => person(x, 376, 1.3, k, i % 2)); wall(); });
  cell(5, () => { fade(['#a9c4b8', '#efe2b6'], 0, 230); hills('#6f8a52', 230, 50); shape('#87a05c', [[0, 226], [w, 214], [w, h], [0, h]]); for (const [x, y, s] of [[70, 268, 1.1], [446, 262, 1.2], [262, 236, .8]]) { line('#5a3f28', 13 * s, [[x, y], [x, y - 74 * s]]); c.fillStyle = '#4f7a4a'; for (const [a, b, r] of [[-28, -84, 34], [26, -88, 36], [0, -116, 38]]) oval(x + a * s, y + b * s, r * s, r * .84 * s); c.fillStyle = '#c0603a'; for (let k = 0; k < 9; k++) oval(x + (random() - .5) * 90 * s, y - (70 + random() * 66) * s, 4, 4); } for (let k = 0; k < 90; k++) { c.fillStyle = ['#d9573c', '#efc24a', '#f5efe0', '#8a5aa0'][k % 4]; oval(random() * w, 290 + random() * 90, 4, 4); } [[150, 4], [210, 2], [320, 0], [372, 5]].forEach(([x, k], i) => person(x, 352, 1.2, k, i % 2)); wall(); }); yield;
  const gold = () => { fade(['#e3bb5a', '#c9953a']); for (let k = 0; k < 900; k++) { c.fillStyle = `rgb(${random() > .5 ? '255 236 170' : '140 92 24'} / .16)`; c.fillRect(random() * w, random() * h, 12, 9); } };
  cell(6, () => { gold(); line('#5a3a1e', 20, [[256, 372], [256, 200]]); for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const y = 300 - k * 48, r = 150 - k * 22; c.strokeStyle = '#5a3a1e'; c.lineWidth = 9 - k; c.beginPath(); c.moveTo(256, y); c.bezierCurveTo(256 + s * r * .5, y, 256 + s * r, y - 8, 256 + s * r, y - 46); c.stroke(); for (let j = 0; j < 9; j++) { c.fillStyle = ['#2f6b48', '#3f8a5a', '#1f5a4a'][j % 3]; oval(256 + s * r * (.35 + j * .085), y - 12 - j * 4 + (j % 2) * 16, 13, 7, s * .6); } c.fillStyle = '#b3262c'; oval(256 + s * r, y - 56, 10, 10); } for (const [x, y, s] of [[120, 90, 1], [392, 90, -1], [256, 48, 1]]) { shape('#fbf7ea', [[x - 26 * s, y + 4], [x - 4 * s, y - 4], [x - 10 * s, y - 26], [x + 14 * s, y - 6], [x + 26 * s, y - 8], [x + 18 * s, y + 6], [x, y + 14]]); } });
  cell(7, () => { gold(); for (const s of [-1, 1]) { shape('#f4ecd6', [[256 + s * 20, 150], [256 + s * 120, 60], [256 + s * 150, 170], [256 + s * 96, 300], [256 + s * 34, 220]]); for (let k = 0; k < 6; k++) line('#c9a24e', 4, [[256 + s * 40, 168 + k * 10], [256 + s * (140 - k * 7), 110 + k * 32]]); } shape('#2f4f9a', [[214, 140], [298, 140], [330, 372], [182, 372]]); shape('#3f66b8', [[244, 140], [268, 140], [280, 372], [232, 372]]); c.fillStyle = '#f7e08a'; oval(256, 92, 52, 52); c.fillStyle = '#b57d52'; oval(256, 98, 27, 34); c.fillStyle = '#5a3a1e'; c.beginPath(); c.ellipse(256, 88, 30, 30, 0, Math.PI, 6.2832); c.fill(); line('#e3b88e', 13, [[226, 210], [256, 190], [286, 210]]); }); yield;
  cell(8, () => { c.fillStyle = '#d8cdb6'; c.fillRect(0, 0, w, h); c.strokeStyle = '#8a6a34'; c.lineWidth = 12; c.strokeRect(18, 18, w - 36, h - 36); c.fillStyle = '#4a3a22'; c.textAlign = 'center'; c.font = '700 92px Georgia, serif'; c.fillText('GRACE', 256, 196); c.font = '600 44px Georgia, serif'; c.fillText('COME IN PEACE', 256, 280); });
  cell(9, () => { c.fillStyle = '#23365e'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8b23a'; oval(150, 130, 62, 62); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832; line('#e8b23a', 9, [[150 + 76 * Math.cos(a), 130 + 76 * Math.sin(a)], [150 + 104 * Math.cos(a), 130 + 104 * Math.sin(a)]]); } c.fillStyle = '#e9e4d2'; oval(370, 130, 56, 56); c.fillStyle = '#23365e'; oval(394, 116, 50, 50); for (let j = 0; j < 5; j++) { c.strokeStyle = ['#3f86b8', '#7fc0c8', '#e9e4d2', '#2f6b9a', '#5aa0b0'][j]; c.lineWidth = 15; c.beginPath(); for (let x = -40; x <= w + 40; x += 8) c[x > -40 ? 'lineTo' : 'moveTo'](x, 268 + j * 24 + 13 * Math.sin(x / 34 + j)); c.stroke(); } weave(); }); yield;
  function weave() { for (let y = 0; y < h; y += 3) { c.fillStyle = 'rgb(0 0 0 / .1)'; c.fillRect(0, y, w, 1); } for (let x = 0; x < w; x += 4) { c.fillStyle = 'rgb(255 255 255 / .05)'; c.fillRect(x, 0, 1, h); } c.strokeStyle = '#c9a24e'; c.lineWidth = 14; c.strokeRect(7, 7, w - 14, h - 14); }
  cell(10, () => { c.fillStyle = '#7d2630'; c.fillRect(0, 0, w, h); for (const x of [90, 170, 342, 422]) { line('#e8b23a', 6, [[x, 360], [x + (256 - x) * .08, 110]]); for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { c.fillStyle = '#f1cf72'; oval(x + (256 - x) * .08 + s * 15, 100 + k * 23, 8, 17, s * .6); } } line('#4f7a4a', 11, [[256, 366], [246, 270], [268, 180], [256, 60]]); for (let k = 0; k < 8; k++) { c.fillStyle = '#5f9a5a'; oval(256 + (k % 2 ? 34 : -34), 90 + k * 32, 24, 14, k % 2 ? .5 : -.5); } for (const [x, y] of [[214, 190], [300, 240], [226, 300]]) for (let k = 0; k < 9; k++) { c.fillStyle = '#6d4a9e'; oval(x + ((k % 3) - 1) * 13, y + Math.floor(k / 3) * 13, 8, 8); } weave(); });
  cell(11, () => { c.fillStyle = '#8d2630'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d6a84c'; c.lineWidth = 30; c.strokeRect(34, 10, w - 68, h - 20); c.fillStyle = '#d6a84c'; for (let k = 0; k < 6; k++) { const y = 46 + k * 58; oval(256, y, 70, 12); c.fillStyle = '#23365e'; oval(256, y, 40, 7); c.fillStyle = '#d6a84c'; } speckle(c, w, h, random, 5000, ['rgb(0 0 0 / .1)', 'rgb(255 220 190 / .08)']); }); yield;
  cell(12, () => { fade(['#101f4a', '#2c3f74', '#6a5a78'], 0, 280); c.fillStyle = '#f6e7b4'; for (let k = 0; k < 60; k++) oval(random() * w, random() * 200, 1.7, 1.7); { const p = []; for (let k = 0; k < 16; k++) { const r = k % 2 ? 10 : 34, a = (k / 16) * 6.2832 - 1.5708; p.push([256 + r * Math.cos(a), 62 + r * Math.sin(a)]); } c.fillStyle = 'rgb(255 236 170 / .16)'; c.beginPath(); c.moveTo(256, 62); c.lineTo(150, 340); c.lineTo(362, 340); c.fill(); shape('#fff3c4', p); } shape('#5b4a34', [[0, 280], [w, 268], [w, h], [0, h]]); shape('#6d4a2c', [[130, 330], [130, 210], [256, 140], [382, 210], [382, 330]]); shape('#2b1c14', [[156, 330], [156, 222], [256, 168], [356, 222], [356, 330]]); shape('#d9a84c', [[216, 330], [226, 300], [286, 300], [296, 330]]); c.fillStyle = '#ffe9b0'; oval(256, 294, 30, 11); person(196, 338, 1.15, 1); person(318, 338, 1.2, 0); [[60, 4], [104, 2], [418, 3], [464, 5]].forEach(([x, k], i) => person(x, 356, 1.15, k, i % 2)); c.fillStyle = '#e9e4d2'; for (const x of [28, 144, 380]) { oval(x, 356, 20, 13); c.fillStyle = '#3a332c'; oval(x + 20, 350, 7, 7); c.fillStyle = '#e9e4d2'; } wall(); });
  cell(13, () => { fade(['#9cc3d6', '#dfe9dc'], 0, 200); hills('#8ba36a', 210, 60); water(206, ['#6fb0c4', '#2f6f94'], 'rgb(255 255 250 / .5)'); for (const [x, y, s] of [[256, 96, 2.2], [120, 150, 1], [410, 140, 1.1]]) shape('#fdfaf0', [[x - 34 * s, y + 6 * s], [x - 6 * s, y - 4 * s], [x - 14 * s, y - 36 * s], [x + 16 * s, y - 8 * s], [x + 34 * s, y - 10 * s], [x + 24 * s, y + 8 * s], [x, y + 18 * s]]); wall(); }); yield;
  cell(14, () => { const tones = ['#a33a2c', '#2f5a86', '#c08a2c', '#4f7a4a', '#6d4a7e', '#d9c79e', '#c86a84', '#3f8a8a']; for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) { const x = i * 64, y = j * 64, k = (i * 3 + j * 5) % 8; c.fillStyle = tones[k]; c.fillRect(x, y, 64, 64); c.fillStyle = tones[(k + 3) % 8]; if ((i + j) % 3 === 0) { c.beginPath(); c.moveTo(x + 32, y + 52); c.bezierCurveTo(x + 2, y + 30, x + 14, y + 8, x + 32, y + 22); c.bezierCurveTo(x + 50, y + 8, x + 62, y + 30, x + 32, y + 52); c.fill(); } else if ((i + j) % 3 === 1) { c.beginPath(); c.moveTo(x + 32, y + 8); c.lineTo(x + 56, y + 32); c.lineTo(x + 32, y + 56); c.lineTo(x + 8, y + 32); c.fill(); } else { oval(x + 32, y + 32, 20, 20); c.fillStyle = tones[(k + 5) % 8]; oval(x + 32, y + 32, 9, 9); } c.strokeStyle = 'rgb(255 250 230 / .6)'; c.lineWidth = 1.4; c.setLineDash([5, 4]); c.strokeRect(x + 3, y + 3, 58, 58); c.setLineDash([]); } });
  return map;
}

function* everything() {
  const maps = {};
  for (const [name, draw] of Object.entries({ stone, floor, wood: oak, labyrinth, rose })) { maps[name] = draw(); yield; }
  maps.panes = yield* panes(); maps.art = yield* pictures();
  return { ...(yield* roomsInSteps()), maps };
}

/** The two bronze leaves, five gilt panels each, one mesh a leaf. */
function doorLeaves() {
  const { at: [u, v], half, height } = DOOR, w = half - .02, material = new THREE.MeshBasicMaterial({ name: 'grace-door', vertexColors: true }), tone = new THREE.Color(), random = seeded(1452);
  return [0, 1].map((k) => {
    const to = k ? -1 : 1, list = [];
    const block = (x, y, a, b, d, color, z = 0) => { const g = new THREE.BoxGeometry(a, b, d).translate(to * x, y, z), n = g.attributes.normal, c = []; tone.set(color); for (let i = 0; i < n.count; i++) { const l = .62 + .3 * Math.abs(n.getZ(i)) + .2 * Math.max(0, n.getY(i)); c.push(tone.r * l, tone.g * l, tone.b * l); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); list.push(g); };
    block(w / 2, height / 2, w, height - .02, .08, '#6b4a26');
    for (let j = 0; j < 5; j++) { const y = .54 + j * .97; block(w / 2, y, w - .42, .82, .13, '#c4974a'); block(w / 2, y, w - .56, .7, .15, '#a87a38'); for (let q = 0; q < 9; q++) { const s = .1 + random() * .14; block(.42 + random() * (w - .84), y - .22 + random() * .24, .07, s * 1.8, .2, '#dcb264'); } block(w / 2, y + .24, w - .7, .05, .18, '#dcb264'); for (const x of [.1, w - .1]) block(x, y, .09, .3, .15, '#c4974a'); }
    for (const z of [-.12, .12]) block(w - .22, 1.2, .05, .5, .05, '#dcb264', z);
    const leaf = new THREE.Mesh(mergeGeometries(list), material); leaf.name = 'grace-door-leaf-' + k; leaf.position.set(u - to * half, FLOOR, v);
    return { door: 0, node: leaf, turn: k ? 1 : -1 };
  });
}

export const graceLook = {
  leaves: null,
  open(model) {
    model.traverse((o) => { if (o.name === 'cathedral-doors') o.visible = false; });
    // (the shipped shape has a wall and window shapes behind the drawn front)
    cutOpening(model, { by: [-50, -48.5], drop: (lo, hi) => lo[0] > 3.6 && hi[0] < 12.7 && lo[2] > -50 && hi[2] < -48.5 });
    // (and the walls of its own towers inside, one sees them from the bronze doors)
    cutRoom(model, [[1.12, .05, -47.25], [15.08, 18, 20]]);
    return this.leaves = doorLeaves();
  },
  load: () => between(everything()),
  build({ parts, maps }, { model }) {
    const outside = []; // (its towers and transept reach into the chapels: it steps aside while the camera is in)
    model.traverse((o) => { if (o.isMesh && o.name !== 'cathedral-doors') outside.push(o); });
    const group = new THREE.Group(), night = { value: 0 };
    group.name = 'grace-inside';
    group.add(...drawParts(parts, maps, { name: 'grace-inside', night, exposure: EXPOSURE }));
    for (const { node } of this.leaves) group.add(node);
    return { group, update({ night: dark, within }) { night.value = dark; for (const o of outside) o.visible = !within; } };
  },
};
