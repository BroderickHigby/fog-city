// Signwriter's boards of the 1890s: gold script with a dark edge on painted
// wood. They take the light of the day, with enough of their own for the night.
import * as T from 'three';
import { painted } from './craft.js';
import { SCRIPTS, fitScript } from './signs.mjs';

// (written out in full, so that the build finds and ships both files)
const files = {
  baths: new URL('../fonts/great-vibes.woff2', import.meta.url).href,
  cliff: new URL('../fonts/playball.woff2', import.meta.url).href,
};
const loads = {};
function hand(name) {
  return loads[name] ??= new FontFace(SCRIPTS[name].family, `url(${files[name]})`).load().then(font => {
    document.fonts.add(font);
  });
}

function board(c, W, H, ground) {
  c.fillStyle = ground; c.fillRect(0, 0, W, H);
  // Brushed paint over boards, weathered at the edges.
  let seed = 1896;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = i % 2 ? '#ffffff07' : '#0000000f';
    c.fillRect(random() * W * 1.2 - W * .2, random() * H, W * (.1 + .4 * random()), 1 + random() * 2);
  }
  for (let i = 0; i < 90; i++) {
    const edge = i % 2 ? random() * 14 : H - random() * 14;
    c.fillStyle = '#6d5a3f55'; c.fillRect(random() * W, edge, 2 + random() * 9, 1 + random() * 3);
  }
}

function flourish(c, W, H) {
  c.strokeStyle = '#c79a4b'; c.lineCap = 'round';
  c.lineWidth = 5; c.strokeRect(11, 11, W - 22, H - 22);
  c.lineWidth = 1.6; c.strokeRect(20, 20, W - 40, H - 40);
  for (const [x, y, sx, sy] of [[20, 20, 1, 1], [W - 20, 20, -1, 1], [20, H - 20, 1, -1], [W - 20, H - 20, -1, -1]]) {
    c.save(); c.translate(x, y); c.scale(sx, sy); c.lineWidth = 2.6;
    c.beginPath(); c.moveTo(4, 46); c.bezierCurveTo(6, 12, 12, 6, 46, 4);
    c.moveTo(12, 30); c.bezierCurveTo(30, 34, 34, 30, 28, 20); c.bezierCurveTo(22, 14, 14, 22, 21, 27);
    c.stroke(); c.restore();
  }
}

// Scrollwork that fills the board on both sides of a short name.
function scrolls(c, W, H, inner) {
  c.strokeStyle = c.fillStyle = '#d9a955'; c.lineCap = 'round';
  for (const s of [-1, 1]) {
    c.save(); c.translate(W / 2 + s * inner, H / 2); c.scale(s, 1);
    const long = W / 2 - inner - 44;
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(long * .35, -34, long * .6, 30, long, 0); c.stroke();
    c.lineWidth = 3;
    for (const v of [-1, 1]) {
      c.beginPath(); c.moveTo(long * .15, -v * 7); c.bezierCurveTo(long * .45, v * 44, long * .85, v * 40, long * .72, v * 17);
      c.bezierCurveTo(long * .64, v * 9, long * .55, v * 20, long * .65, v * 24); c.stroke();
    }
    c.beginPath(); c.moveTo(long + 10, 0); c.lineTo(long + 2, 7); c.lineTo(long - 6, 0); c.lineTo(long + 2, -7); c.fill();
    c.restore();
  }
}

/** A script sign facing +z (before `angle`), w by h metres, its ink `lettering` metres wide at most. */
export function scriptSign(root, text, x, y, z, w, h, angle = 0, { script = 'baths', lettering = w * .86, ground = '#0f2f31' } = {}) {
  const W = 1024, H = Math.round(W * h / w);
  const map = painted(W, H, c => { board(c, W, H, ground); flourish(c, W, H); });
  const material = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .42, roughness: .62 });
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), material);
  mesh.name = 'Sign · ' + text;
  mesh.position.set(x, y, z);
  mesh.rotation.y = angle;
  mesh.receiveShadow = true;
  root.add(mesh);
  // The name goes on when its script has arrived. Should the file fail, the browser's own cursive stands in.
  hand(script).catch(() => {}).then(() => {
    const c = map.image.getContext('2d');
    c.font = `200px "${SCRIPTS[script].family}", cursive`;
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
    const ink = c.measureText(text);
    const { scale, x: px, y: py } = fitScript(ink, W * lettering / w, H * .76);
    const half = scale * (ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight) / 2;
    if (W / 2 - half > 130) scrolls(c, W, H, half + 22);
    c.save(); c.translate(W / 2 + px, H / 2 + py); c.scale(scale, scale);
    // Cut shade below right, a dark edge, then the gold, with a light pass on its upper half.
    c.strokeStyle = c.fillStyle = '#030d0e'; c.lineWidth = 13;
    c.save(); c.translate(5, 6); c.strokeText(text, 0, 0); c.restore();
    c.strokeText(text, 0, 0);
    const gold = c.createLinearGradient(0, -150, 0, 50);
    for (const [at, tone] of [[0, '#fff3c4'], [.42, '#f3cd77'], [.56, '#c98f35'], [.72, '#f0c76c'], [1, '#a8742a']]) gold.addColorStop(at, tone);
    c.strokeStyle = c.fillStyle = gold; c.lineWidth = 4.5;
    c.strokeText(text, 0, 0); c.fillText(text, 0, 0);
    c.restore();
    map.needsUpdate = true;
  });
  return mesh;
}
