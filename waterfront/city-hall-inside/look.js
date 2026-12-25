// How the inside of City Hall looks: every surface, flag and picture is drawn here in code. shape.mjs has the light.
import * as THREE from 'three';
import { painted } from '../sutro-baths/craft.js';
import { between, drawParts } from '../interiors/drawn.js';
import { cutOpening } from '../interiors/opening.js';
import { DOOR, FLOOR } from './plan.mjs';
import { roomsInSteps } from './shape.mjs';

const EXPOSURE = 1.32;
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const speckle = (c, W, H, random, n, tones, size = 2) => { for (let i = 0; i < n; i++) { c.fillStyle = tones[Math.floor(random() * tones.length)]; c.fillRect(random() * W, random() * H, size, size); } };
/** A vein that wanders across a slab. */
const vein = (c, random, x, y, w, h, tone, wide) => { c.strokeStyle = tone; c.lineWidth = wide; c.beginPath(); let a = x + random() * w, b = y; c.moveTo(a, b); while (b < y + h) { a += (random() - .5) * w * .3; b += h * (.08 + random() * .14); c.lineTo(a, b); } c.stroke(); };

/** Blocks of pale limestone, 3 m of wall. */
const stone = () => painted(512, 512, (c, W) => {
  const random = seeded(15), rows = 6, h = W / rows;
  c.fillStyle = '#e6e0d4'; c.fillRect(0, 0, W, W);
  for (let j = 0; j < rows; j++) for (let i = -1; i < 3; i++) {
    const w = W / 2, x = i * w + (j % 2 ? w / 2 : 0), l = 88 + random() * 6, tone = `hsl(${38 + random() * 6} 22% ${l}%)`;
    if (i === -1 || i === 2) { if (j % 2 === 0 || i === 2) continue; }
    for (const o of i === -1 ? [0, W] : [0]) { c.fillStyle = tone; c.fillRect(x + o + 1, j * h + 1, w - 2, h - 2); }
  }
  speckle(c, W, W, random, 5200, ['rgb(120 100 70 / .07)', 'rgb(255 255 250 / .16)']);
  c.fillStyle = 'rgb(120 104 82 / .32)'; for (let j = 0; j < rows; j++) c.fillRect(0, j * h, W, 1.6);
  for (let j = 0; j < rows; j++) for (let i = 0; i < 2; i++) c.fillRect(i * (W / 2) + (j % 2 ? W / 4 : 0), j * h, 1.4, h);
});
/** Pink Tennessee marble in squares with a paler border. */
const marble = () => painted(512, 512, (c, W) => {
  const random = seeded(7), s = W / 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    c.fillStyle = (i + j) % 2 ? '#d3aa98' : '#e2c4b4'; c.fillRect(i * s, j * s, s, s);
    c.save(); c.beginPath(); c.rect(i * s, j * s, s, s); c.clip();
    for (let k = 0; k < 7; k++) vein(c, random, i * s, j * s, s, s, `rgb(${random() > .5 ? '255 240 232' : '150 92 78'} / .2)`, .8 + random() * 2);
    c.restore();
  }
  speckle(c, W, W, random, 3000, ['rgb(255 244 236 / .13)', 'rgb(120 70 60 / .1)']);
  c.strokeStyle = '#a4796a'; c.lineWidth = 1.6; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) c.strokeRect(i * s + .8, j * s + .8, s - 1.6, s - 1.6);
});
/** The floor under the dome: one design, 68 feet wide. */
const rose = () => painted(1024, 1024, (c, W) => {
  const random = seeded(29), M = W / 2, pink = '#dcb9a8', deep = '#b98070', pale = '#efe0d2', grey = '#8f8680';
  c.fillStyle = pink; c.fillRect(0, 0, W, W);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { c.fillStyle = (i + j) % 2 ? '#d8b2a0' : '#e4c8b9'; c.fillRect(i * 64, j * 64, 64, 64); }
  for (let k = 0; k < 90; k++) vein(c, random, random() * W, random() * W, 90, 130, `rgb(${random() > .5 ? '255 240 232' : '150 92 78'} / .16)`, 1 + random() * 2);
  const ring = (r, w, tone) => { c.strokeStyle = tone; c.lineWidth = w; c.beginPath(); c.arc(M, M, r, 0, 7); c.stroke(); };
  c.strokeStyle = deep; c.lineWidth = 20; c.strokeRect(26, 26, W - 52, W - 52); c.strokeStyle = pale; c.lineWidth = 6; c.strokeRect(44, 44, W - 88, W - 88);
  c.fillStyle = pale; c.beginPath(); c.arc(M, M, 420, 0, 7); c.fill(); ring(420, 14, deep); ring(396, 4, grey);
  for (let k = 0; k < 32; k++) { const a = (k / 32) * 6.2832, b = a + .098; c.fillStyle = k % 2 ? deep : pink; c.beginPath(); c.moveTo(M + 150 * Math.cos(a), M + 150 * Math.sin(a)); c.lineTo(M + 380 * Math.cos(a), M + 380 * Math.sin(a)); c.lineTo(M + 380 * Math.cos(b + .098), M + 380 * Math.sin(b + .098)); c.closePath(); c.fill(); }
  for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832; c.fillStyle = k % 2 ? grey : '#c79384'; c.beginPath(); c.moveTo(M + 330 * Math.cos(a), M + 330 * Math.sin(a)); c.lineTo(M + 130 * Math.cos(a + .2), M + 130 * Math.sin(a + .2)); c.lineTo(M + 130 * Math.cos(a - .2), M + 130 * Math.sin(a - .2)); c.fill(); }
  c.fillStyle = pale; c.beginPath(); c.arc(M, M, 136, 0, 7); c.fill(); ring(136, 8, deep); ring(116, 3, grey);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832; c.save(); c.translate(M, M); c.rotate(a); c.fillStyle = k % 2 ? deep : grey; c.beginPath(); c.moveTo(0, -104); c.lineTo(20, -24); c.lineTo(0, 0); c.lineTo(-20, -24); c.fill(); c.restore(); }
  speckle(c, W, W, random, 9000, ['rgb(255 244 236 / .12)', 'rgb(120 70 60 / .08)']);
});
/** Oak in panels, 2.4 m. */
const oak = () => painted(512, 512, (c, W) => {
  const random = seeded(12);
  c.fillStyle = '#d6c4ac'; c.fillRect(0, 0, W, W);
  for (let i = 0; i < 260; i++) { const x = random() * W, w = .6 + random() * 3; c.strokeStyle = `rgb(${110 + random() * 60} ${76 + random() * 40} ${40 + random() * 30} / ${.08 + random() * .16})`; c.lineWidth = w; for (const o of [-W, 0]) { c.beginPath(); c.moveTo(x + o, 0); c.bezierCurveTo(x + o + 14, 160, x + o - 14, 340, x + o, W); c.stroke(); } }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x = i * 256 + 26, y = j * 256 + 26; c.strokeStyle = 'rgb(60 34 14 / .6)'; c.lineWidth = 5; c.strokeRect(x, y, 204, 204); c.strokeStyle = 'rgb(255 236 200 / .5)'; c.lineWidth = 2; c.strokeRect(x + 5, y + 5, 204, 204); c.strokeStyle = 'rgb(60 34 14 / .25)'; c.strokeRect(x + 16, y + 16, 172, 172); }
});
/** Blue, with the city's flower. */
const carpet = () => painted(256, 256, (c, W) => {
  const random = seeded(4);
  c.fillStyle = '#29456f'; c.fillRect(0, 0, W, W);
  for (const [x, y] of [[64, 64], [192, 192]]) { for (const [n, r, tone] of [[12, 30, '#b88a3e'], [10, 21, '#d9b25f'], [8, 12, '#f0d79a']]) for (let k = 0; k < n; k++) { c.save(); c.translate(x, y); c.rotate((k / n) * 6.2832 + r); c.fillStyle = tone; c.beginPath(); c.ellipse(0, -r * .62, r * .2, r * .46, 0, 0, 7); c.fill(); c.restore(); } }
  c.strokeStyle = '#1b3154'; c.lineWidth = 4; for (const [x, y] of [[192, 64], [64, 192]]) { c.beginPath(); c.moveTo(x, y - 26); c.lineTo(x + 26, y); c.lineTo(x, y + 26); c.lineTo(x - 26, y); c.closePath(); c.stroke(); }
  speckle(c, W, W, random, 5000, ['rgb(255 255 255 / .05)', 'rgb(0 0 20 / .1)']);
});
/** Milky glass in bronze bars, one light a tile of four panes. */
const sky = () => painted(256, 256, (c, W) => {
  const random = seeded(2), n = 4, s = W / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const l = 91 + random() * 6; c.fillStyle = `hsl(${198 + random() * 14} 26% ${l}%)`; c.fillRect(i * s, j * s, s, s); }
  c.fillStyle = '#5f5a50'; for (let k = 0; k < n; k++) { c.fillRect(k * s - 1.6, 0, 3.2, W); c.fillRect(0, k * s - 1.6, W, 3.2); } c.fillRect(W - 1.6, 0, 1.6, W); c.fillRect(0, W - 1.6, W, 1.6);
});
/** A coffer with a gilt rosette. */
const coffer = () => painted(256, 256, (c, W) => {
  c.fillStyle = '#efe6d3'; c.fillRect(0, 0, W, W);
  for (const [k, tone] of [[18, '#c9b795'], [26, '#fbf4e4'], [38, '#d2c1a1'], [46, '#a9bccb']]) { c.fillStyle = tone; c.fillRect(k, k, W - 2 * k, W - 2 * k); }
  c.strokeStyle = '#c79a4b'; c.lineWidth = 5; c.strokeRect(12, 12, W - 24, W - 24); c.lineWidth = 3; c.strokeRect(50, 50, W - 100, W - 100);
  for (let k = 0; k < 8; k++) { c.save(); c.translate(W / 2, W / 2); c.rotate((k * Math.PI) / 4); c.fillStyle = k % 2 ? '#d8ac55' : '#efcf86'; c.beginPath(); c.ellipse(0, -30, 13, 28, 0, 0, 7); c.fill(); c.restore(); }
  c.fillStyle = '#a87a30'; c.beginPath(); c.arc(W / 2, W / 2, 13, 0, 7); c.fill();
});

/** Sixteen cells of 512 x 384: reliefs, flags, the ship, the city's story, a dial. */
function* pictures() {
  let c;
  const map = painted(2048, 1536, (context) => { c = context; }), w = 512, h = 384, random = seeded(1915);
  const cell = (i, draw) => { c.save(); c.beginPath(); c.rect((i % 4) * w, Math.floor(i / 4) * h, w, h); c.clip(); c.translate((i % 4) * w, Math.floor(i / 4) * h); draw(); c.restore(); };
  const field = (tone) => { c.fillStyle = tone; c.fillRect(0, 0, w, h); };
  /** Things cut in stone: a shade below, a light above, the body between. */
  const carve = (draw) => { for (const [dx, dy, tone] of [[4, 6, '#a8967766'], [-2, -3, '#fffaf0'], [0, 0, '#e3d8c2']]) { c.save(); c.translate(dx, dy); c.fillStyle = c.strokeStyle = tone; draw(); c.restore(); } };
  const limb = (pts, wide) => { c.lineWidth = wide; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(...pts[0]); for (const p of pts.slice(1)) c.lineTo(...p); c.stroke(); };
  const oval = (x, y, a, b, t = 0) => { c.beginPath(); c.ellipse(x, y, a, b, t, 0, 7); c.fill(); };
  /** A seated figure in a robe that looks to `s`. */
  const figure = (x, y, k, s, arm) => { oval(x, y - 120 * k, 17 * k, 21 * k); limb([[x, y - 96 * k], [x - s * 6 * k, y - 40 * k]], 46 * k); limb([[x - s * 4 * k, y - 30 * k], [x + s * 46 * k, y - 26 * k], [x + s * 50 * k, y + 32 * k]], 32 * k); limb([[x - s * 14 * k, y - 20 * k], [x - s * 2 * k, y + 34 * k]], 40 * k); limb([[x + s * 6 * k, y - 84 * k], ...arm.map(([a, b]) => [x + s * a * k, y - b * k])], 13 * k); };
  cell(0, () => { field('#d8ccb4'); // Father Time with his glass between two figures, over a ship and a rising sun
    c.strokeStyle = '#c4b698'; c.lineWidth = 3; for (let k = 0; k < 22; k++) { const a = Math.PI + (k / 21) * Math.PI; c.beginPath(); c.moveTo(w / 2 + 70 * Math.cos(a), 250 + 70 * Math.sin(a)); c.lineTo(w / 2 + 330 * Math.cos(a), 250 + 330 * Math.sin(a)); c.stroke(); }
    carve(() => { figure(256, 262, 1.35, 1, [[34, 62], [50, 92]]); limb([[238, 130], [196, 176], [178, 262]], 26); limb([[274, 130], [318, 178], [334, 262]], 26); limb([[256, 118], [256, 146]], 22); }); carve(() => { c.beginPath(); c.moveTo(308, 104); c.lineTo(340, 104); c.lineTo(327, 126); c.lineTo(340, 148); c.lineTo(308, 148); c.lineTo(321, 126); c.fill(); }); carve(() => { figure(98, 290, 1.1, 1, [[34, 50], [62, 44]]); figure(414, 290, 1.1, -1, [[34, 60], [58, 92]]); }); carve(() => { c.fillRect(30, 332, w - 60, 18); }); c.fillStyle = '#8b7a58'; c.font = '600 20px Georgia, serif'; c.textAlign = 'center'; c.fillText('O GLORIOUS CITY OF OUR HEARTS', w / 2, 374); });
  yield;
  const discs = [ // equality, liberty, strength, learning
    () => { figure(238, 262, 1.25, 1, [[40, 70], [66, 96]]); c.lineWidth = 9; c.beginPath(); c.moveTo(336, 76); c.lineTo(384, 158); c.lineTo(288, 158); c.closePath(); c.stroke(); },
    () => { figure(236, 262, 1.25, 1, [[44, 88], [80, 112]]); limb([[334, 124], [352, 92], [384, 70]], 6); for (const [x, y] of [[344, 96], [362, 88], [366, 66], [384, 78]]) oval(x, y, 13, 6, .6); },
    () => { figure(256, 262, 1.3, -1, [[30, 60], [56, 96]]); limb([[180, 62], [186, 306]], 15); oval(180, 58, 22, 22); },
    () => { figure(222, 262, 1.25, 1, [[34, 58], [58, 52]]); c.fillRect(276, 180, 56, 40); figure(352, 300, .72, -1, [[26, 60], [40, 56]]); figure(398, 306, .6, -1, [[26, 60], [40, 56]]); }];
  for (const [k, draw] of discs.entries()) { cell(1 + k, () => { field('#dccfb7'); const g = c.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, 230); g.addColorStop(0, '#e2d7c1'); g.addColorStop(1, '#c6b797'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.save(); c.translate(w * .06, h * .04); c.scale(.88, .92); carve(draw); c.restore(); }); yield; }
  cell(5, () => { for (let k = 0; k < 13; k++) { c.fillStyle = k % 2 ? '#f4f1ea' : '#a82a35'; c.fillRect(0, (k * h) / 13, w, h / 13 + 1); } c.fillStyle = '#26345e'; c.fillRect(0, 0, w * .4, (h * 7) / 13); c.fillStyle = '#fff'; for (let j = 0; j < 9; j++) for (let i = 0; i < (j % 2 ? 5 : 6); i++) star(17 + i * 34 + (j % 2 ? 17 : 0), 13 + j * 22, 7); });
  function star(x, y, r) { c.beginPath(); for (let k = 0; k < 10; k++) { const a = (k / 10) * 6.2832 - Math.PI / 2, q = k % 2 ? r * .4 : r; c.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); } c.fill(); }
  cell(6, () => { field('#f3efe4'); c.fillStyle = '#a5262f'; c.fillRect(0, h * .84, w, h * .16); star(74, 74, 34); c.fillStyle = '#6d4a2c'; oval(250, 190, 96, 46); oval(352, 168, 38, 30, .3); oval(384, 182, 22, 14, .3); oval(340, 138, 10, 12); for (const x of [176, 222, 292, 334]) limb2([[x, 200], [x - 8, 258]], 26); c.fillStyle = '#5d7a3c'; oval(256, 270, 150, 12); c.fillStyle = '#3a2a1c'; c.font = '700 30px Georgia, serif'; c.textAlign = 'center'; c.fillText('CALIFORNIA REPUBLIC', w / 2, 312); });
  function limb2(pts, wide) { c.strokeStyle = '#6d4a2c'; limb(pts, wide); }
  cell(7, () => { field('#f6f3ea'); c.strokeStyle = '#c99a35'; c.lineWidth = 34; c.strokeRect(17, 17, w - 34, h - 34); for (const [x, s, tone] of [[-26, .8, '#d9652b'], [26, .8, '#d9652b'], [0, 1.1, '#e98f35'], [0, .6, '#f4c55a']]) { c.fillStyle = tone; c.beginPath(); c.moveTo(256 + x, 180 - 90 * s); c.bezierCurveTo(256 + x + 60 * s, 190, 256 + x + 60 * s, 270, 256, 280); c.bezierCurveTo(256 + x - 60 * s, 270, 256 + x - 60 * s, 190, 256 + x, 180 - 90 * s); c.fill(); }
    c.fillStyle = '#2d2a33'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(256, 214); c.bezierCurveTo(256 + s * 40, 130, 256 + s * 96, 116, 256 + s * 124, 84); c.bezierCurveTo(256 + s * 118, 170, 256 + s * 70, 226, 256, 250); c.fill(); } oval(256, 206, 18, 40); oval(260, 158, 13, 15); c.fillStyle = '#c99a35'; c.font = '700 26px Georgia, serif'; c.textAlign = 'center'; c.fillText('ORO EN PAZ · FIERRO EN GUERRA', w / 2, 326); });
  yield;
  cell(8, () => { field('#6b4425'); c.strokeStyle = '#c79a4b'; c.lineWidth = 12; c.strokeRect(14, 14, w - 28, h - 28); c.fillStyle = '#3f5d6d'; c.beginPath(); c.ellipse(256, 192, 200, 140, 0, 0, 7); c.fill(); c.strokeStyle = '#d8ac55'; c.lineWidth = 9; c.stroke(); ship(256, 262, 86, '#e8d9b4', '#c79a4b'); c.strokeStyle = '#d8ac55'; c.lineWidth = 4; for (let k = 0; k < 4; k++) { c.beginPath(); for (let x = 110; x <= 402; x += 8) c.lineTo(x, 272 + k * 14 + 4 * Math.sin(x / 13 + k)); c.stroke(); } });
  function ship(x, y, s, sail, hull) { c.fillStyle = hull; c.beginPath(); c.moveTo(x - s, y - s * .36); c.lineTo(x + s * 1.1, y - s * .3); c.lineTo(x + s * .75, y); c.lineTo(x - s * .75, y); c.fill(); for (const m of [-.55, .05, .6]) { c.fillStyle = hull; c.fillRect(x + m * s - 2, y - s * 1.8, 4, s * 1.5); c.fillStyle = sail; for (const [a, b] of [[.45, .95], [1, 1.35], [1.4, 1.7]]) { c.beginPath(); c.moveTo(x + m * s - s * .22, y - s * a); c.quadraticCurveTo(x + m * s + s * .12, y - s * (a + b) / 2, x + m * s - s * .17, y - s * b); c.lineTo(x + m * s + s * .17, y - s * b); c.quadraticCurveTo(x + m * s + s * .36, y - s * (a + b) / 2, x + m * s + s * .22, y - s * a); c.fill(); } } }
  yield;
  // four sepia views: the ruin of 1906, the new dome in its steel, the fair of 1915, Market Street
  const sepia = (sky0, sky1, line, ground) => { const g = c.createLinearGradient(0, 0, 0, line); g.addColorStop(0, sky0); g.addColorStop(1, sky1); field('#cdb78f'); c.fillStyle = g; c.fillRect(0, 0, w, line); c.fillStyle = ground; c.fillRect(0, line, w, h - line); };
  const dome = (x, base, r, tone, steel) => { c.fillStyle = c.strokeStyle = tone; if (steel) { c.lineWidth = 3; for (let k = -4; k <= 4; k++) { c.beginPath(); c.ellipse(x, base, Math.abs((k / 4) * r) || .5, r * 1.25, 0, Math.PI, 2 * Math.PI); c.stroke(); } for (let k = 1; k < 5; k++) { const y = base - (r * 1.25 * k) / 5, q = r * Math.sqrt(1 - ((k / 5) ** 2)); c.beginPath(); c.moveTo(x - q, y); c.lineTo(x + q, y); c.stroke(); } } else { c.beginPath(); c.ellipse(x, base, r, r * 1.25, 0, Math.PI, 2 * Math.PI); c.fill(); } c.fillRect(x - 6, base - r * 1.25 - 40, 12, 44); };
  const captions = ['CITY HALL AFTER APRIL 18, 1906', 'THE NEW DOME GOES UP, 1914', 'THE FAIR OF 1915', 'MARKET STREET, 1915'];
  const views = [
    () => { sepia('#b79f78', '#e2d0a8', 250, '#7d6747'); dome(256, 118, 46, '#4a3a26', true); c.fillStyle = '#5b4830'; c.fillRect(206, 118, 100, 132); c.fillStyle = '#b9a27a'; for (let k = 0; k < 6; k++) c.fillRect(214 + k * 15, 130, 6, 104); c.fillStyle = '#4e3d28'; for (const [x, y, a, b] of [[40, 170, 60, 80], [112, 196, 86, 54], [310, 186, 90, 64], [412, 160, 58, 90]]) { c.beginPath(); c.moveTo(x, y + b); c.lineTo(x, y + random() * 20); for (let k = 1; k < 6; k++) c.lineTo(x + (a * k) / 5, y + random() * 40); c.lineTo(x + a, y + b); c.fill(); } for (let k = 0; k < 200; k++) { c.fillStyle = random() > .5 ? '#4b3a26' : '#a38a62'; c.fillRect(random() * w, 250 + random() ** 1.6 * 80, 6 + random() * 18, 4 + random() * 8); } for (let k = 0; k < 9; k++) { c.fillStyle = 'rgb(90 74 52 / .16)'; oval(120 + random() * 300, 60 + random() * 90, 70, 26); } },
    () => { sepia('#a8926c', '#ecdcb6', 286, '#8b7551'); c.fillStyle = '#6a563a'; c.fillRect(60, 206, 392, 80); c.fillStyle = '#c8b288'; for (let k = 0; k < 22; k++) c.fillRect(70 + k * 17.4, 216, 7, 62); c.fillStyle = '#5b4830'; c.fillRect(196, 158, 120, 50); dome(256, 158, 58, '#3d2f1e', true); for (const [x, s] of [[120, 1], [404, -1]]) { limb3([[x, 206], [x, 60]], 6); limb3([[x, 96], [x + s * 110, 42]], 5); limb3([[x, 60], [x + s * 110, 42], [x + s * 110, 110]], 2); } },
    () => { sepia('#5b5a62', '#d8b98a', 280, '#7b8078'); c.fillStyle = '#efdcae'; for (let k = 0; k < 6; k++) { const s = 62 - k * 10; c.fillRect(256 - s, 280 - (k + 1) * 38, 2 * s, 38); } for (const x of [96, 416]) dome(x, 220, 40, '#d6bd8c'); c.fillStyle = '#d6bd8c'; c.fillRect(40, 220, 112, 60); c.fillRect(360, 220, 112, 60); for (let k = 0; k < 8; k++) { c.strokeStyle = 'rgb(255 236 190 / .32)'; c.lineWidth = 14; c.beginPath(); c.moveTo(256, 280); c.lineTo(-60 + k * 90, -20); c.stroke(); } for (let k = 0; k < 46; k++) { c.fillStyle = 'rgb(255 236 190 / .4)'; c.fillRect(130 + random() * 250, 284 + random() * 50, 20 + random() * 30, 2); } },
    () => { sepia('#c2ad85', '#eadbb8', 210, '#9b8763'); for (let k = 0; k < 7; k++) { const t = k / 7, x = 200 * t, y = 30 + 130 * t, a = 34 * (1 - t) + 6; for (const m of [x, w - x - a]) { c.fillStyle = k % 2 ? '#7a6545' : '#8d7651'; c.fillRect(m, y, a + 6, 300 - y - 70 * t); c.fillStyle = '#c9b58b'; for (let j = 0; j < 7; j++) c.fillRect(m + a * .25, y + 12 + j * 22 * (1 - t * .7), a * .5, 9 * (1 - t * .6)); } } c.fillStyle = '#8d7651'; c.fillRect(246, 110, 20, 100); c.beginPath(); c.moveTo(242, 112); c.lineTo(256, 80); c.lineTo(270, 112); c.fill(); for (const [x, y, s] of [[150, 260, 1.2], [306, 236, .8]]) { c.fillStyle = '#4b3b26'; c.fillRect(x, y - 40 * s, 84 * s, 42 * s); c.fillStyle = '#d9c69c'; for (let k = 0; k < 5; k++) c.fillRect(x + 7 * s + k * 15 * s, y - 32 * s, 10 * s, 15 * s); c.fillStyle = '#2f2416'; for (const q of [16, 66]) oval(x + q * s, y + 4 * s, 7 * s, 7 * s); } for (let k = 0; k < 26; k++) { const y = 236 + random() * 90, s = (y - 190) / 90; c.fillStyle = '#3f3120'; const x = random() * w; c.fillRect(x, y - 18 * s, 6 * s, 18 * s); oval(x + 3 * s, y - 21 * s, 4 * s, 4 * s); } }];
  function limb3(pts, wide) { c.strokeStyle = '#4a3a26'; limb(pts, wide); }
  for (const [k, draw] of views.entries()) { cell(9 + k, () => { draw(); speckle(c, w, h, random, 1600, ['rgb(255 240 205 / .1)', 'rgb(40 26 10 / .1)']); c.fillStyle = '#efe3c6'; c.fillRect(0, h - 44, w, 44); c.fillStyle = '#4a3a26'; c.font = '600 24px Georgia, serif'; c.textAlign = 'center'; c.fillText(captions[k], w / 2, h - 14); }); yield; }
  cell(13, () => { field('#efe6cf'); c.save(); c.scale(w / h, 1); c.fillStyle = '#f8f2e2'; oval(h / 2, h / 2, 178, 178); c.strokeStyle = '#8a6a34'; c.lineWidth = 12; c.stroke(); c.fillStyle = '#3a2c1a'; c.font = '700 38px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, k) => { const a = (k / 12) * 6.2832 - Math.PI / 2; c.fillText(n, h / 2 + 140 * Math.cos(a), h / 2 + 140 * Math.sin(a)); }); c.strokeStyle = '#2b2014'; for (const [a, r, t] of [[-2.35, 78, 11], [-.95, 118, 7]]) { c.lineWidth = t; c.lineCap = 'round'; c.beginPath(); c.moveTo(h / 2, h / 2); c.lineTo(h / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a)); c.stroke(); } c.restore(); });
  yield;
  return map;
}

function* everything() {
  const maps = {};
  for (const [name, draw] of Object.entries({ stone, floor: marble, rose, wood: oak, carpet, sky, coffer })) { maps[name] = draw(); yield; }
  maps.art = yield* pictures();
  return { ...(yield* roomsInSteps()), maps };
}

/** Two bronze and glass leaves in the middle arch of the Polk Street front. */
function doorLeaves() {
  const { at: [u, v], half, height } = DOOR, w = half - .02, bronze = new THREE.MeshBasicMaterial({ name: 'city-hall-door', color: 0x59452b }), gold = new THREE.MeshBasicMaterial({ name: 'city-hall-door-gold', color: 0xc9993f });
  const pane = new THREE.MeshBasicMaterial({ name: 'city-hall-door-glass', color: 0xc9d8d6, transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false });
  return [0, 1].map((k) => {
    const leaf = new THREE.Group(), to = k ? -1 : 1, top = height - .02;
    const bar = (m, x, y, bw, bh, depth = .06) => { const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, depth), m); b.position.set(to * x, y, 0); leaf.add(b); };
    bar(bronze, .07, top / 2, .14, top); bar(bronze, w - .06, top / 2, .12, top); bar(bronze, w / 2, .3, w, .6); bar(bronze, w / 2, top - .1, w, .2); bar(bronze, w / 2, 1.9, w, .06); bar(bronze, w / 2, top / 2, .05, top); bar(gold, w / 2, .3, w - .4, .34, .08); bar(gold, w - .2, 1.2, .04, .7, .2);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - .2, top - .7), pane);
    glass.position.set((to * w) / 2, .6 + (top - .8) / 2, 0); leaf.add(glass);
    leaf.name = 'city-hall-door-leaf-' + k; leaf.position.set(u - to * half, FLOOR, v);
    return { door: 0, node: leaf, turn: k ? 1 : -1 };
  });
}

export const cityHallLook = {
  leaves: null,
  open(model) {
    // The middle arch is drawn shut, with its door painted on one pane, and the foot of the wall runs across it.
    const half = DOOR.half + .02;
    cutOpening(model, { by: [-48.5, -47.3], half, drop: (lo, hi) => lo[0] > -half && hi[0] < half && lo[1] > -.1 && hi[1] < 6 && lo[2] > -47.5,
      split: (lo, hi) => lo[0] < -half && hi[0] > half && hi[1] > .5 && hi[1] < 1 && hi[2] < -47.9 });
    return this.leaves = doorLeaves();
  },
  load: () => between(everything()),
  build({ parts, maps }) {
    const group = new THREE.Group(), night = { value: 0 };
    group.name = 'city-hall-inside';
    group.add(...drawParts(parts, maps, { name: 'city-hall-inside', night, exposure: EXPOSURE }));
    for (const { node } of this.leaves) group.add(node);
    return { group, update({ night: dark }) { night.value = dark; } };
  },
};
