// How the inside of the Academy of Sciences looks: every surface and picture is drawn here in code. shape.mjs has the
// light, life.js what moves.
import * as THREE from 'three';
import { painted } from '../sutro-baths/craft.js';
import { between, drawParts } from '../interiors/drawn.js';
import { cutOpening } from '../interiors/opening.js';
import { createLife } from './life.js';
import { DOOR, FLOOR } from './plan.mjs';
import { roomsInSteps } from './shape.mjs';

const EXPOSURE = 1.3;
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const speckle = (c, W, H, random, n, tones, size = 2) => { for (let i = 0; i < n; i++) { c.fillStyle = tones[Math.floor(random() * tones.length)]; c.fillRect(random() * W, random() * H, size, size); } };

/** Polished concrete in 3 m bays. */
const floor = () => painted(512, 512, (c, W) => {
  const random = seeded(8); c.fillStyle = '#cfccc4'; c.fillRect(0, 0, W, W);
  for (let k = 0; k < 60; k++) { const x = random() * W, y = random() * W, r = 30 + random() * 90; for (const a of [-W, 0, W]) for (const b of [-W, 0, W]) { const g = c.createRadialGradient(x + a, y + b, 0, x + a, y + b, r); g.addColorStop(0, `rgb(${random() > .5 ? '255 252 244' : '120 116 108'} / .07)`); g.addColorStop(1, 'transparent'); c.fillStyle = g; c.fillRect(x + a - r, y + b - r, 2 * r, 2 * r); } }
  speckle(c, W, W, random, 7000, ['rgb(90 86 80 / .12)', 'rgb(255 255 250 / .16)', 'rgb(160 120 90 / .1)']); c.fillStyle = 'rgb(110 106 98 / .55)'; c.fillRect(0, 0, W, 1.5); c.fillRect(0, 0, 1.5, W);
});
/** Warm limestone blocks, 3.6 m of wall. */
const stone = () => painted(512, 512, (c, W) => {
  const random = seeded(19), h = W / 6; c.fillStyle = '#d9cbac'; c.fillRect(0, 0, W, W);
  for (let j = 0; j < 6; j++) for (let i = 0; i < 3; i++) { const w = W / 3, x = i * w + (j % 2 ? w / 2 : 0), tone = `hsl(${39 + random() * 6} ${28 + random() * 10}% ${76 + random() * 8}%)`; for (const o of [0, -W]) { c.fillStyle = tone; c.fillRect(x + o + 1, j * h + 1, w - 2, h - 2); } }
  speckle(c, W, W, random, 7000, ['rgb(110 84 46 / .09)', 'rgb(255 250 232 / .16)']);
});
/** The sky over the city without its lights: the Milky Way, and a few pictures joined by lines. */
const stars = () => painted(1024, 1024, (c, W) => {
  const random = seeded(53), g = c.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2); g.addColorStop(0, '#050a1c'); g.addColorStop(.7, '#0a1634'); g.addColorStop(.93, '#1f2f5c'); g.addColorStop(1, '#5a4a63'); c.fillStyle = g; c.fillRect(0, 0, W, W);
  c.save(); c.translate(W / 2, W / 2); c.rotate(.7); for (let k = 0; k < 420; k++) { const x = (random() - .5) * W, y = (random() + random() + random() - 1.5) * 105 + Math.sin(x / 130) * 26, r = 14 + random() * 46, q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgb(${random() > .4 ? '150 170 230' : '220 170 190'} / .055)`); q.addColorStop(1, 'transparent'); c.fillStyle = q; c.fillRect(x - r, y - r, 2 * r, 2 * r); } for (let k = 0; k < 2600; k++) { c.fillStyle = `rgb(255 255 255 / ${.12 + random() * .5})`; c.fillRect((random() - .5) * W, (random() + random() + random() - 1.5) * 90, 1, 1); } c.restore();
  for (let k = 0; k < 1500; k++) { const s = random() ** 7 * 2.6 + .5; c.fillStyle = ['#ffffff', '#cfe0ff', '#ffe6c4'][k % 3]; c.globalAlpha = .4 + random() * .6; c.beginPath(); c.arc(random() * W, random() * W, s, 0, 7); c.fill(); } c.globalAlpha = 1;
  const figures = [[[300, 360], [352, 340], [396, 352], [440, 370], [452, 420], [516, 424], [522, 372], [440, 370]], [[640, 560], [664, 612], [648, 660], [690, 604], [664, 612], [630, 604], [700, 540], [690, 604]], [[560, 220], [600, 250], [642, 226], [680, 262], [724, 240]], [[310, 640], [350, 610], [398, 634], [380, 690], [330, 700], [310, 640]]];
  for (const line of figures) { c.strokeStyle = 'rgb(130 180 255 / .5)'; c.lineWidth = 1.4; c.beginPath(); line.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.stroke(); for (const [x, y] of line) { c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 3.4, 0, 7); c.fill(); } }
  const moon = c.createRadialGradient(770, 420, 2, 770, 420, 60); moon.addColorStop(0, 'rgb(255 250 225 / .5)'); moon.addColorStop(1, 'transparent'); c.fillStyle = moon; c.fillRect(700, 350, 140, 140); c.fillStyle = '#f7f0d8'; c.beginPath(); c.arc(770, 420, 18, 0, 7); c.fill(); c.fillStyle = 'rgb(170 160 140 / .5)'; for (const [x, y, r] of [[764, 415, 5], [776, 426, 4], [774, 412, 3]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
});

/** Sixteen cells of 512 x 384. */
function* pictures() {
  let c; const map = painted(2048, 1536, (context) => { c = context; }), w = 512, h = 384, random = seeded(1853);
  const cell = (i, draw) => { c.save(); c.beginPath(); c.rect((i % 4) * w, Math.floor(i / 4) * h, w, h); c.clip(); c.translate((i % 4) * w, Math.floor(i / 4) * h); c.lineCap = c.lineJoin = 'round'; draw(); c.restore(); };
  const fade = (stops, y0 = 0, y1 = h) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((t, i) => g.addColorStop(i / (stops.length - 1), t)); c.fillStyle = g; c.fillRect(0, y0, w, y1 - y0); };
  const oval = (x, y, a, b, t = 0) => { c.beginPath(); c.ellipse(x, y, a, b, t, 0, 7); c.fill(); }, line = (pts, wide, tone) => { if (tone) c.strokeStyle = tone; c.lineWidth = wide; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.stroke(); };
  const shape = (pts, tone) => { c.fillStyle = tone; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.fill(); };
  const grass = (y0, tones, n = 420, tall = 34) => { for (let k = 0; k < n; k++) { const y = y0 + random() ** .7 * (h - y0) + 6, x = random() * w, s = tall * (.3 + ((y - y0) / (h - y0)) * .9); line([[x, y], [x + (random() - .5) * s * .5, y - s]], 1 + random() * 1.6, tones[Math.floor(random() * tones.length)]); } };
  const acacia = (x, y, s) => { line([[x, y], [x + 4 * s, y - 40 * s], [x - 14 * s, y - 74 * s]], 6 * s, '#4c3824'); line([[x + 4 * s, y - 40 * s], [x + 26 * s, y - 76 * s]], 4 * s); for (const [a, b, r] of [[-30, -84, 40], [16, -92, 46], [44, -80, 34], [-4, -78, 44]]) { c.fillStyle = ['#5c7436', '#6d8640', '#4c642e'][Math.floor(random() * 3)]; oval(x + a * s, y + b * s, r * s, 10 * s); } };
  const savanna = (sky, far, near) => { fade(sky, 0, 230); shape([[0, 214], [90, 176], [170, 206], [270, 168], [380, 204], [470, 180], [512, 200], [512, 240], [0, 240]], far); fade(near, 222, h); };
  /** A walking beast from its side: legs, trunk, neck and head as thick strokes. */
  const beast = (x, y, s, tone, { neck, head, leg = 58, long = 74, deep = 34, tail = true }) => { for (const [a, b] of [[-long * .42, -4], [-long * .3, 7], [long * .34, -6], [long * .46, 6]]) line([[x + a * s, y - leg * s], [x + (a + b * .5) * s, y - leg * .5 * s], [x + (a + b) * s, y]], 8 * s, tone); c.fillStyle = tone; oval(x, y - (leg + deep * .35) * s, long * .6 * s, deep * .6 * s); line([[x + long * .42 * s, y - (leg + deep * .5) * s], [x + neck[0] * s, y - neck[1] * s]], neck[2] * s, tone); c.fillStyle = tone; oval(x + (neck[0] + head[0] * .5) * s, y - (neck[1] - head[1] * .3) * s, head[0] * s, head[1] * s, .45); if (tail) line([[x - long * .58 * s, y - (leg + deep * .5) * s], [x - long * .72 * s, y - leg * .6 * s]], 3 * s); };
  const stripes = (x, y, s, n) => { for (let k = 0; k < n; k++) { const a = -40 + (k / (n - 1)) * 84; line([[x + a * s, y - 88 * s], [x + (a - 4) * s, y - 70 * s], [x + (a + 1) * s, y - 54 * s]], 4 * s, '#26211e'); } };
  cell(0, () => { savanna(['#6fa7cf', '#bcd5da', '#f1e3c0'], '#8b9a86', ['#c9a95c', '#a4843f']); acacia(410, 246, 1.1); acacia(80, 236, .6); for (const [x, y, s] of [[150, 300, .8], [300, 318, 1.15], [420, 344, .9]]) { beast(x, y, s, '#f2ece0', { neck: [58, 120, 20], head: [17, 9] }); stripes(x, y, s, 9); for (let k = 0; k < 4; k++) line([[x + (40 + k * 5) * s, y - (96 + k * 8) * s], [x + (52 + k * 4) * s, y - (88 + k * 9) * s]], 3.4 * s, '#26211e'); line([[x + 34 * s, y - 100 * s], [x + 58 * s, y - 132 * s]], 6 * s, '#26211e'); } grass(300, ['#d8bb6a', '#b8953f', '#8f7431']); }); yield;
  cell(1, () => { savanna(['#e99a5b', '#f6c987', '#f9e6bd'], '#a77f61', ['#b98a48', '#7f5c2c']); c.fillStyle = '#fff3cf'; oval(376, 150, 30, 30); acacia(90, 262, 1.5); for (const [x, y, s] of [[260, 318, 1], [400, 300, .72]]) { beast(x, y, s, '#d79a4e', { neck: [74, 212, 17], head: [18, 9], leg: 84, long: 66, deep: 40 }); c.fillStyle = '#8f5526'; for (let k = 0; k < 46; k++) { const t = random(), on = k < 24; oval(on ? x + (random() - .5) * 66 * s : x + (28 + 44 * t) * s, on ? y - (84 + random() * 28) * s : y - (108 + 96 * t) * s + 4, 5 * s, 4 * s, random()); } for (const a of [70, 80]) line([[x + a * s, y - 218 * s], [x + (a - 3) * s, y - 234 * s]], 4 * s, '#8f5526'); } grass(312, ['#c89850', '#9a6f30', '#e0b468'], 360); }); yield;
  cell(2, () => { savanna(['#89b6cc', '#d9dfcc', '#f4e4bd'], '#93987b', ['#d1b366', '#a7853f']); shape([[30, 330], [70, 262], [180, 244], [330, 250], [440, 290], [480, 340]], '#9b8a74'); shape([[70, 262], [180, 244], [330, 250], [300, 268], [130, 276]], '#b7a68c'); acacia(452, 250, .9); // two lions on their rock
    c.fillStyle = '#c99551'; oval(236, 236, 66, 23); oval(178, 242, 26, 22); line([[290, 236], [330, 252], [356, 244]], 7, '#c99551'); c.fillStyle = '#7a4a24'; oval(170, 206, 37, 39); c.fillStyle = '#d6a763'; oval(164, 206, 21, 24); oval(158, 218, 13, 10); c.fillStyle = '#2b1c12'; for (const x of [155, 170]) oval(x, 201, 3, 3); oval(155, 213, 5, 3); line([[180, 254], [150, 258]], 13, '#c99551'); c.fillStyle = '#cf9f5f'; oval(368, 268, 44, 16); oval(326, 252, 18, 16); for (const x of [316, 336]) oval(x, 238, 5, 6); c.fillStyle = '#2b1c12'; for (const x of [320, 331]) oval(x, 250, 2.2, 2.2); grass(326, ['#dcc070', '#b3903e', '#93762f'], 300); }); yield;
  cell(3, () => { savanna(['#7fb0c9', '#cfe0da', '#efe7c6'], '#7c9180', ['#a9b063', '#7d8a3f']); c.fillStyle = '#8fc0cf'; c.beginPath(); c.ellipse(170, 292, 190, 24, 0, 0, 7); c.fill(); acacia(60, 246, .8); for (const [x, y, s] of [[330, 326, 1.35], [180, 282, .7]]) { const tone = '#8b8580'; for (const a of [-44, -26, 26, 46]) line([[x + a * s, y - 60 * s], [x + a * s, y]], 21 * s, a % 4 ? '#7c7671' : tone); c.fillStyle = tone; oval(x, y - 84 * s, 68 * s, 40 * s); oval(x + 70 * s, y - 100 * s, 30 * s, 30 * s); c.fillStyle = '#9d9690'; oval(x + 50 * s, y - 98 * s, 22 * s, 32 * s, .2); line([[x + 92 * s, y - 92 * s], [x + 102 * s, y - 50 * s], [x + 92 * s, y - 16 * s], [x + 104 * s, y - 8 * s]], 12 * s, tone); line([[x + 86 * s, y - 78 * s], [x + 112 * s, y - 62 * s], [x + 126 * s, y - 72 * s]], 6 * s, '#f1ead6'); c.fillStyle = '#1f1b19'; oval(x + 82 * s, y - 104 * s, 3 * s, 3 * s); } grass(320, ['#b8bd68', '#8d9a45', '#d3c878'], 380); }); yield;
  cell(4, () => { savanna(['#a6c6cf', '#e8dcc0', '#f3d7a6'], '#a38d6b', ['#d8bd79', '#ab8a48']); acacia(256, 236, 1.2); acacia(450, 230, .6); for (const [x, y, s] of [[110, 296, .72], [226, 318, .95], [388, 330, 1.05], [320, 280, .5]]) { beast(x, y, s, '#c58a4c', { neck: [54, 112, 12], head: [13, 7], leg: 62, long: 62, deep: 27 }); c.fillStyle = '#f4e7cf'; oval(x, y - 62 * s, 30 * s, 7 * s); line([[x - 24 * s, y - 70 * s], [x + 28 * s, y - 70 * s]], 5 * s, '#3b2618'); for (const a of [52, 58]) line([[x + a * s, y - 118 * s], [x + (a - 8) * s, y - 138 * s], [x + (a - 2) * s, y - 152 * s]], 3 * s, '#2c2019'); } grass(306, ['#e4cb88', '#bf9d55', '#98793a']); }); yield;
  cell(5, () => { fade(['#7db5d8', '#c2dfe8', '#eef1e4'], 0, 210); fade(['#2f84a6', '#5fb2c4'], 200, 290); for (let k = 0; k < 40; k++) line([[random() * w, 206 + random() * 80], [random() * w * .1 + random() * w, 208 + random() * 80]], 1, 'rgb(255 255 255 / .16)'); shape([[0, 170], [70, 150], [150, 196], [210, 214], [0, 214]], '#7f8a86'); fade(['#e8d9b0', '#cdb988'], 282, h); for (let k = 0; k < 26; k++) { c.fillStyle = ['#8d8373', '#a49a88', '#776e60'][k % 3]; const x = random() * w, y = 280 + random() * 70, r = 10 + random() * 26; oval(x, y, r * 1.4, r * .8); } });
  const deep = (a = '#0b3a6e', b = '#1f8fc0', d = '#8fe3ea') => { fade([d, b, a]); for (let k = 0; k < 9; k++) { const x = random() * w, g = c.createLinearGradient(x, 0, x - 60, h); g.addColorStop(0, 'rgb(220 255 255 / .22)'); g.addColorStop(1, 'transparent'); c.fillStyle = g; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 40, 0); c.lineTo(x - 20, h); c.lineTo(x - 110, h); c.fill(); } };
  const fish = (x, y, s, tone, dir = 1) => { c.fillStyle = tone; oval(x, y, 15 * s, 8 * s); shape([[x - 12 * s * dir, y], [x - 24 * s * dir, y - 8 * s], [x - 24 * s * dir, y + 8 * s]], tone); c.fillStyle = '#10151c'; oval(x + 9 * s * dir, y - 2 * s, 1.7 * s, 1.7 * s); };
  cell(6, () => { deep(); for (let k = 0; k < 34; k++) { const x = (k / 33) * w, s = 20 + random() * 46, y = h - 6 - random() * 40; c.globalAlpha = .72; c.fillStyle = ['#b1507c', '#3f7f9e', '#c0763f', '#6a55a8', '#4f9c84'][k % 5]; if (k % 3 === 0) oval(x, y, s * .8, s * .55); else if (k % 3 === 1) for (let j = 0; j < 6; j++) line([[x, h], [x + (j - 2.5) * s * .28, y - s * (.5 + random() * .6)]], 7, c.fillStyle); else { shape([[x - 5, h], [x + 5, h], [x + s * .7, y - s * .4], [x - s * .7, y - s * .4]], c.fillStyle); } c.globalAlpha = 1; } for (let k = 0; k < 40; k++) fish(random() * w, 40 + random() * 220, .35 + random() * .4, ['#ffd23f', '#e8f3ff', '#ff8b3d', '#7fd3ff'][k % 4], random() > .5 ? 1 : -1); }); yield;
  cell(7, () => { fade(['#2a5fd0', '#1a3fa8', '#101f66']); for (let k = 0; k < 9; k++) { const x = 40 + (k * 157) % 440, y = 40 + (k * 83) % 280, s = .6 + random() * .8, tone = k % 2 ? '255 190 225' : '200 225 255'; for (let j = -3; j <= 3; j++) { c.strokeStyle = `rgb(${tone} / .5)`; c.lineWidth = 1.6 * s; c.beginPath(); c.moveTo(x + j * 6 * s, y); c.bezierCurveTo(x + j * 9 * s, y + 24 * s, x + j * 3 * s, y + 44 * s, x + j * 8 * s, y + (62 + random() * 24) * s); c.stroke(); } const g = c.createRadialGradient(x, y - 8 * s, 2, x, y, 30 * s); g.addColorStop(0, `rgb(${tone} / .95)`); g.addColorStop(1, `rgb(${tone} / .35)`); c.fillStyle = g; c.beginPath(); c.moveTo(x - 27 * s, y + 5 * s); c.bezierCurveTo(x - 27 * s, y - 34 * s, x + 27 * s, y - 34 * s, x + 27 * s, y + 5 * s); c.quadraticCurveTo(x, y + 13 * s, x - 27 * s, y + 5 * s); c.fill(); } });
  cell(8, () => { deep('#0d3b3c', '#2b8a86', '#a9e6c9'); for (let k = 0; k < 15; k++) { const x = 16 + k * 34 + random() * 12; line(Array.from({ length: 14 }, (_, j) => [x + Math.sin(j * .7 + k) * 9, h - j * 30]), 5, '#4d6a25'); c.fillStyle = k % 2 ? '#7b8f33' : '#5f7a2c'; for (let j = 0; j < 13; j++) oval(x + Math.sin(j * .7 + k) * 9 + (j % 2 ? 13 : -13), h - j * 30, 15, 5, j % 2 ? -.5 : .5); } for (let k = 0; k < 9; k++) fish(random() * w, 60 + random() * 260, 1 + random() * .5, k % 3 ? '#ff7a2e' : '#c4d3cf', random() > .5 ? 1 : -1); });
  cell(9, () => { deep('#0e2f66', '#2276bf', '#9ad8f2'); for (let k = 0; k < 24; k++) fish(random() * w, 40 + random() * 280, .8 + random() * .9, ['#ffd23f', '#3f7bff', '#ff5a7a', '#ffffff', '#4be0b8'][k % 5], random() > .5 ? 1 : -1); c.fillStyle = '#4c6a86'; oval(300, 130, 130, 26, -.08); shape([[290, 108], [330, 72], [340, 110]], '#4c6a86'); shape([[180, 140], [130, 108], [138, 170]], '#4c6a86'); c.fillStyle = '#c4d4df'; oval(312, 144, 100, 11, -.08); c.fillStyle = '#0c141c'; oval(404, 118, 3.5, 3.5); shape([[330, 148], [306, 190], [352, 150]], '#43607b'); }); yield;
  const label = (text, y = h - 26, tone = '#f4ead2') => { c.fillStyle = tone; c.font = '700 26px Georgia, serif'; c.textAlign = 'center'; c.fillText(text, w / 2, y); };
  cell(10, () => { fade(['#123a57', '#0d2a43']); c.strokeStyle = 'rgb(200 230 240 / .12)'; for (let k = 1; k < 9; k++) { line([[0, k * 42], [w, k * 42]], 1); line([[k * 57, 0], [k * 57, h]], 1); } const whale = (x, y, s, tone) => { shape([[x - 200 * s, y], [x - 120 * s, y - 34 * s], [x + 20 * s, y - 40 * s], [x + 150 * s, y - 12 * s], [x + 210 * s, y - 34 * s], [x + 196 * s, y], [x + 212 * s, y + 24 * s], [x + 150 * s, y + 6 * s], [x, y + 26 * s], [x - 140 * s, y + 28 * s]], tone); line([[x - 196 * s, y + 4 * s], [x - 100 * s, y + 6 * s]], 2, '#0d2a43'); shape([[x - 70 * s, y + 16 * s], [x - 30 * s, y + 62 * s], [x - 44 * s, y + 18 * s]], tone); }; whale(256, 130, 1.02, '#7fb0c9'); whale(150, 246, .5, '#9cc7d6'); whale(372, 262, .42, '#5f93ae'); label('BLUE WHALE · 87 FEET'); }); 
  cell(11, () => { fade(['#f0e6cd', '#e2d2ab']); for (let k = 0; k < 8; k++) { const x = 76 + (k % 4) * 120, y = 96 + Math.floor(k / 4) * 136, tone = ['#d4682c', '#3c78b8', '#e2ad2f', '#8a4a9c', '#4c9a6a', '#c23f4f', '#5a6cc0', '#e58a4c'][k]; for (const s of [-1, 1]) { shape([[x, y], [x + s * 46, y - 46], [x + s * 50, y - 8], [x + s * 8, y + 8]], tone); shape([[x, y + 4], [x + s * 38, y + 6], [x + s * 24, y + 42]], tone); c.fillStyle = '#221a14'; oval(x + s * 36, y - 28, 6, 6); } line([[x, y - 18], [x, y + 28]], 6, '#221a14'); } label('BUTTERFLIES', h - 20, '#4a3a26'); });
  cell(12, () => { fade(['#2a2433', '#4a2f33', '#b1532f']); shape([[0, h], [0, 300], [150, 250], [210, 150], [240, 146], [262, 150], [330, 256], [w, 310], [w, h]], '#2b1d1c'); shape([[210, 150], [262, 150], [250, 176], [270, 240], [244, 300], [236, 230], [222, 190]], '#ff8b32'); for (let k = 0; k < 70; k++) { c.fillStyle = ['#ffb24a', '#ff7a2c', '#ffe08a'][k % 3]; const a = -1.57 + (random() - .5) * 1.5, r = 20 + random() * 120; oval(236 + Math.cos(a) * r, 146 + Math.sin(a) * r, 2.4, 2.4); } label('INSIDE THE EARTH', h - 22); });
  cell(13, () => { c.fillStyle = '#2b4a63'; c.fillRect(0, 0, w, h); c.save(); c.translate(w / 2, h / 2); c.scale(w / h, 1); for (let k = 0; k < 16; k++) { c.rotate(Math.PI / 8); c.fillStyle = k % 2 ? '#e8d9b0' : '#c9964a'; c.beginPath(); c.moveTo(0, -(k % 2 ? 110 : 168)); c.lineTo(15, -28); c.lineTo(-15, -28); c.fill(); } for (const [r, t] of [[176, 6], [122, 3], [30, 5]]) { c.strokeStyle = '#e8d9b0'; c.lineWidth = t; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); } c.fillStyle = '#1d3346'; oval(0, 0, 25, 25); c.restore(); });
  cell(14, () => { fade(['#1a3f35', '#0f2b26']); c.fillStyle = '#2f6b4a'; for (let k = 0; k < 60; k++) oval(random() * w, 260 + random() * 120, 40, 8, random() * 3); const frog = (x, y, s, tone, dots) => { for (const q of [-1, 1]) { line([[x + q * 26 * s, y + 14 * s], [x + q * 54 * s, y - 2 * s], [x + q * 58 * s, y + 34 * s]], 10 * s, tone); } c.fillStyle = tone; oval(x, y, 34 * s, 30 * s); oval(x, y - 26 * s, 25 * s, 18 * s); for (const q of [-1, 1]) { oval(x + q * 15 * s, y - 40 * s, 9 * s, 9 * s); } c.fillStyle = '#12100e'; for (const q of [-1, 1]) oval(x + q * 15 * s, y - 40 * s, 5 * s, 6 * s); c.fillStyle = dots; for (let k = 0; k < 9; k++) oval(x + (random() - .5) * 44 * s, y + (random() - .4) * 36 * s, 4 * s, 4 * s); }; frog(170, 190, 1.3, '#2f8fe0', '#101c30'); frog(356, 226, 1, '#f0b429', '#1c1710'); label('FROGS OF THE RAINFOREST'); }); yield;
  return map;
}

function* everything() {
  const maps = {};
  for (const [name, draw] of Object.entries({ floor, stone, stars })) { maps[name] = draw(); yield; }
  maps.art = yield* pictures();
  return { ...(yield* roomsInSteps()), maps };
}

/** Two glass leaves in the middle of the porch. */
function doorLeaves() {
  const { at: [u, v], half, height } = DOOR, w = half - .02, steel = new THREE.MeshBasicMaterial({ name: 'academy-door', color: 0x50575c }), pane = new THREE.MeshBasicMaterial({ name: 'academy-door-glass', color: 0xcfe2e6, transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false });
  return [0, 1].map((k) => {
    const leaf = new THREE.Group(), to = k ? -1 : 1;
    for (const [x, y, a, b] of [[.05, height / 2, .1, height], [w - .05, height / 2, .1, height], [w / 2, .1, w, .2], [w / 2, height - .06, w, .12]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, .05), steel); m.position.set(to * x, y, 0); leaf.add(m); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.04, .9, .16), steel); bar.position.set(to * (w - .18), 1.1, 0); leaf.add(bar);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - .1, height - .3), pane); glass.position.set((to * w) / 2, height / 2 + .04, 0); leaf.add(glass);
    leaf.name = 'academy-door-leaf-' + k; leaf.position.set(u - to * half, FLOOR, v);
    return { door: 0, node: leaf, turn: k ? 1 : -1 };
  });
}

export const academyLook = {
  leaves: null,
  open(model) {
    cutOpening(model, { by: [-41.8, -41.4], drop: (lo, hi) => lo[0] > -1.3 && hi[0] < 1.3 && lo[1] > -.3 && hi[1] < 4.4 }); // (the post in the middle of the porch)
    return this.leaves = doorLeaves();
  },
  load: () => between(everything()),
  build({ parts, maps }) {
    const group = new THREE.Group(), night = { value: 0 }, life = createLife(night);
    group.name = 'academy-inside';
    group.add(...drawParts(parts, maps, { name: 'academy-inside', night, exposure: EXPOSURE }), life.group);
    for (const { node } of this.leaves) group.add(node);
    return { group, update({ eye, night: dark }) { night.value = dark; life.update(eye, performance.now() / 1000); } };
  },
};
