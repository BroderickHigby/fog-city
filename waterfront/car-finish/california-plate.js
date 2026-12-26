// The player's license plate: a California plate that says FOG CITY. Owner, 2026-12-25: "on the Fog City, add the
// California plate so it looks cool". The page draws it, so nothing is downloaded: a red script, raised dark blue
// letters on white reflective sheet, stickers, bolts and a raised edge. All lettering here is our own drawing, as
// strokes. The street cars' sheet (plates.js) uses the same script.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';

export const INK = Object.freeze({ field: '#f1f1ec', letters: '#152a5e', script: '#c01f2b', month: '#2f6f9f', year: '#e08a1e' });
/** Places on the plate as shares of its width and height: [x0, y0, x1, y1]; bolts [x, y, radius]. */
export const LAYOUT = Object.freeze({
  field: [.03, .05, .97, .95], script: [.27, .075, .73, .315], letters: [.07, .375, .93, .845],
  stickers: [[.155, .1, .245, .27], [.755, .1, .845, .27]], bolts: [[.105, .15, .02], [.895, .15, .02], [.105, .895, .02], [.895, .895, .02]],
});

// (strokes: M point, L point, C two handles and a point; y runs down)
const SCRIPT = `M15.5 -16 C18.5 -23 10 -27 4.5 -19.5 C-1.5 -11 0 0 8.5 0 C14 0 17 -3 20 -7
M28.5 -8.5 C26 -11.5 20 -9.5 20 -4 C20 1.2 25.5 1 28.3 -5 M28.8 -10 C28 -5 27.6 0 30 0 C32 0 33 -2 34 -4
C39 -12 41.5 -24 38.3 -24 C35 -24 33.8 -10 35 -3 C35.8 1 38.5 0 40.3 -4 L43 -10 C42 -4 42 0 44.2 0 C46 0 47 -2 48 -4
C54 -12 57.5 -24 54 -24 C50.5 -24 50 -5 50 6 C50 11 47 10 48 6 C49 1 53.5 -2 57 -5
M63.5 -10 C58 -10 57 0 61 0 C66 0 67.5 -10 63 -10 C63 -7 67 -7 69.5 -9.5 C70.5 -11 71.5 -10.5 71.5 -9 C73.5 -9 75.5 -10 75 -8 C74 -4 73.8 0 76 0 C78 0 79 -2 80.3 -4
L82.3 -10 C82.2 -6 81.7 -3 81.2 0 C82.2 -6 85.5 -10 87.7 -10 C90.5 -10 87 0 90 0 C92 0 93 -2 94.3 -4 L97 -10 C96 -4 96 0 98.2 0 C100 0 101 -2 102.5 -4
M111.5 -8.5 C109 -11.5 103 -9.5 103 -4 C103 1.2 108.5 1 111.3 -5 M111.8 -10 C111 -5 110.6 0 113 0 C116.5 0 119.5 -3.5 123 -8
M44.6 -15 L45 -15.4 M98.6 -15 L99 -15.4`;
const ROUND = 'C9 0 10 2 10 6 L10 14 C10 18 9 20 5 20 C1 20 0 18 0 14 L0 6 C0 2 1 0 5 0';
const LETTERS = {
  F: [9.4, 'M9.4 0 L0 0 L0 20 M0 9.6 L8 9.6'], O: [10, 'M5 0 ' + ROUND], G: [10, 'M10 5.6 C10 2 9 0 5 0 C1 0 0 2 0 6 L0 14 C0 18 1 20 5 20 C9 20 10 18 10 14 L10 10.8 L6 10.8'],
  C: [10, 'M10 5.6 C10 2 9 0 5 0 C1 0 0 2 0 6 L0 14 C0 18 1 20 5 20 C9 20 10 18 10 14.4'], I: [5.4, 'M0 0 L5.4 0 M2.7 0 L2.7 20 M0 20 L5.4 20'],
  T: [10, 'M0 0 L10 0 M5 0 L5 20'], Y: [10.4, 'M0 0 L5.2 10.6 L10.4 0 M5.2 10.6 L5.2 20'],
};
const GAP = 5.6, SPACE = 6.4, STROKE = 3.6;

const read = (text) => (text.match(/[MLC][^MLC]*/g) ?? []).map((s) => [s[0], s.slice(1).trim().split(/\s+/).map(Number)]);
/** Commands moved, scaled and slanted into a place, and the box of their curves with half a stroke round it. */
function placed(commands, at, pen) {
  const box = [Infinity, Infinity, -Infinity, -Infinity], out = [];
  let last = null;
  const grow = ([x, y]) => { box[0] = Math.min(box[0], x - pen[0]); box[1] = Math.min(box[1], y - pen[1]); box[2] = Math.max(box[2], x + pen[0]); box[3] = Math.max(box[3], y + pen[1]); };
  for (const [kind, n] of commands) {
    const p = [];
    for (let i = 0; i < n.length; i += 2) p.push(at(n[i], n[i + 1]));
    if (kind === 'C') for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; grow([0, 1].map((k) => u ** 3 * last[k] + 3 * u * u * t * p[0][k] + 3 * u * t * t * p[1][k] + t ** 3 * p[2][k])); } else grow(p[0]);
    last = p.at(-1);
    out.push([kind, p.flat()]);
  }
  return { commands: out, box };
}
/** The word "California", as strokes on a plate one wide and one high. */
export function scriptShape() {
  const [x0, y0, x1, y1] = LAYOUT.script, slant = .3, high = 36, wide = 123 + 24 * slant, kx = (x1 - x0 - .02) / wide, ky = (y1 - y0 - .04) / high;
  return placed(read(SCRIPT), (x, y) => [x0 + .006 + (x - y * slant + 2) * kx, y0 + .02 + (y + 25) * ky], [.007, .016]);
}
/** One shape for each letter of `text`, in the middle of the letters' place. */
export function letterShapes(text) {
  const [x0, y0, x1, y1] = LAYOUT.letters, glyphs = [...text].map((c) => LETTERS[c] ?? null);
  const width = glyphs.reduce((sum, g) => sum + (g ? g[0] + GAP : SPACE), -GAP) + STROKE, kx = (x1 - x0) / width, ky = (y1 - y0) / (20 + STROKE);
  let x = x0 + STROKE / 2 * kx;
  const shapes = [];
  for (const g of glyphs) {
    if (!g) { x += SPACE * kx; continue; }
    const from = x;
    shapes.push(placed(read(g[1]), (a, b) => [from + a * kx, y0 + (STROKE / 2 + b) * ky], [STROKE / 2 * kx, STROKE / 2 * ky]));
    x += (g[0] + GAP) * kx;
  }
  return shapes;
}
function stroke(g, commands, W, H, dx = 0, dy = 0) {
  g.beginPath();
  for (const [kind, n] of commands) {
    const p = n.map((v, i) => (i % 2 ? v * H + dy : v * W + dx));
    if (kind === 'M') g.moveTo(...p); else if (kind === 'L') g.lineTo(...p); else g.bezierCurveTo(...p);
  }
  g.stroke();
}
/** The red script on a plate whose top left corner is at 0, 0: a pen that is thicker down than across. */
export function drawScript(g, W, H, color = INK.script) {
  const { commands } = scriptShape();
  g.save();
  g.strokeStyle = color; g.lineCap = g.lineJoin = 'round'; g.lineWidth = W * .0095;
  for (const d of [-.0022, 0, .0022]) stroke(g, commands, W, H, d * W, -d * W * .6);
  g.restore();
}
/** Letters pressed into the plate: `width` is the share of the full stroke. */
function drawLetters(g, text, W, H, width = 1) {
  const shapes = letterShapes(text), corner = shapes[0].commands[1][1][0]; // (F: its corner is half a stroke from its left side)
  g.save();
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = (corner - shapes[0].box[0]) * 2 * W * width;
  for (const s of shapes) stroke(g, s.commands, W, H);
  g.restore();
}
function edge(g, W, H, inset, line) { g.lineWidth = line; g.beginPath(); g.roundRect(inset, inset, W - 2 * inset, H - 2 * inset, H * .07); g.stroke(); }

function colorCanvas(text, W) {
  const H = W / 2, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = INK.field; g.fillRect(0, 0, W, H);
  // (the reflective sheet: a faint sheen from the middle, a little road dirt at the foot)
  const dirt = g.createLinearGradient(0, H * .6, 0, H);
  dirt.addColorStop(0, 'rgba(92,84,70,0)'); dirt.addColorStop(1, 'rgba(92,84,70,.16)');
  g.fillStyle = dirt; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(60,58,52,.45)'; edge(g, W, H, W * .0185, W * .004);
  g.strokeStyle = '#d6d7d2'; edge(g, W, H, W * .012, W * .012);
  drawScript(g, W, H);
  // (pressed out of the sheet: light on their upper left side, shade on the lower right)
  for (const [ink, d] of [['rgba(40,38,34,.42)', .0042], ['#ffffff', -.0036]]) { g.save(); g.translate(d * W, d * W); g.strokeStyle = ink; drawLetters(g, text, W, H); g.restore(); }
  g.strokeStyle = INK.letters; drawLetters(g, text, W, H);
  g.save(); g.translate(-.0016 * W, -.0016 * W); g.strokeStyle = '#24407c'; drawLetters(g, text, W, H, .62); g.restore();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  LAYOUT.stickers.forEach(([x0, y0, x1, y1], i) => {
    g.fillStyle = i ? INK.year : INK.month;
    g.beginPath(); g.roundRect(x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H, W * .008); g.fill();
    g.fillStyle = '#fff'; g.font = `700 ${W * .04}px Arial, sans-serif`;
    g.fillText(i ? '2031' : 'DEC', (x0 + x1) / 2 * W, (y0 + y1) / 2 * H, (x1 - x0) * W * .84);
  });
  for (const [x, y, r] of LAYOUT.bolts) {
    g.fillStyle = '#8e9196'; g.beginPath(); g.arc(x * W, y * H, r * W * .9, 0, 7); g.fill();
    g.strokeStyle = '#4e5157'; g.lineWidth = W * .004; g.beginPath(); g.moveTo((x - r * .5) * W, y * H); g.lineTo((x + r * .5) * W, y * H); g.stroke();
  }
  return c;
}
/** The raised letters, edge and bolts as a normal picture. */
function normalCanvas(text, W) {
  const H = W / 2, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  for (const [width, level] of [[1.12, 70], [1, 150], [.86, 225]]) {
    g.strokeStyle = `rgb(${level},${level},${level})`;
    drawLetters(g, text, W, H, width);
    edge(g, W, H, W * .012, W * .014 * width);
    g.fillStyle = g.strokeStyle;
    for (const [x, y, r] of LAYOUT.bolts) { g.beginPath(); g.arc(x * W, y * H, r * W * .9 * width, 0, 7); g.fill(); }
  }
  const image = g.getImageData(0, 0, W, H), from = Uint8Array.from({ length: W * H }, (_, i) => image.data[i * 4]), at = (x, y) => from[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const nx = (at(x - 1, y) - at(x + 1, y)) / 90, ny = (at(x, y + 1) - at(x, y - 1)) / 90, k = 127.5 / Math.hypot(nx, ny, 1);
    image.data[i] = 127.5 + nx * k; image.data[i + 1] = 127.5 + ny * k; image.data[i + 2] = 127.5 + k;
  }
  g.putImageData(image, 0, 0);
  return c;
}

/** Picture places for a plate from where its corners are: the rear plate is read from behind, the front one from ahead. */
export function plateUv(geometry) {
  const p = geometry.attributes.position, uv = new Float32Array(p.count * 2);
  for (const rear of [true, false]) {
    const own = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getZ(i) > 0 === rear);
    if (!own.length) continue;
    const xs = own.map((i) => p.getX(i)), ys = own.map((i) => p.getY(i)), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
    for (const i of own) { const u = (p.getX(i) - x0) / w; uv[i * 2] = rear ? u : 1 - u; uv[i * 2 + 1] = (p.getY(i) - y0) / h; }
  }
  return new T.BufferAttribute(uv, 2);
}
/** How bright the plate lamp and the reflective sheet make it: 0 by day. */
export const plateLight = (weather) => ({ night: .34, 'blue-hour': .2, dusk: .12 })[weather] ?? 0;

/** Turns the plate of a player's car into this one. Returns { setWeather, dispose }, or null where nothing can be drawn. */
export function fitPlate(mesh, text = 'FOG CITY', anisotropy = 8) {
  if (typeof document === 'undefined') return null;
  const low = pageQuality.level === 'low', { material } = mesh, picture = (canvas, color) => {
    const t = new T.CanvasTexture(canvas);
    if (color) t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  };
  mesh.geometry.setAttribute('uv', plateUv(mesh.geometry));
  material.map = picture(colorCanvas(text, low ? 512 : 1024), true);
  material.normalMap = low ? null : picture(normalCanvas(text, 512), false);
  material.emissiveMap = material.map;
  material.emissive.set('#fff4e2'); material.emissiveIntensity = 0;
  material.color.set('#ffffff');
  material.roughness = .38; material.metalness = 0;
  material.needsUpdate = true;
  return {
    setWeather(id) { material.emissiveIntensity = plateLight(id); },
    dispose() { material.map.dispose(); material.normalMap?.dispose(); },
  };
}
