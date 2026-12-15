// Painted names and signs, drawn once on a 1024 x 512 canvas atlas at run time.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

// [x, y, w, h] in canvas pixels for each label.
export const LABELS = Object.freeze({
  balclutha: [0, 0, 512, 64], hercules: [512, 0, 512, 64], thayer: [0, 64, 512, 64], alma: [512, 64, 256, 64],
  eureka: [768, 64, 256, 64], sanFrancisco: [0, 128, 512, 48],
  crabStation: [0, 176, 512, 80], grotto: [512, 176, 512, 80], freshCrab: [0, 256, 512, 80],
  alioto: [512, 256, 512, 80], chowder: [0, 336, 512, 80], wharfBanner: [512, 336, 256, 176], cocktail: [768, 336, 256, 88],
  sourdough: [768, 424, 256, 88],
});

/** Painted relief of a sign board `height` px tall: [top, height, tint] bands, sky-lit above, shaded below. */
export function boardRelief(height) {
  return [[0, 3, '#ffffff40'], [3, 8, '#ffffff14'], [height - 14, 6, '#00000012'], [height - 8, 4, '#00000026'], [height - 4, 4, '#0000004d']];
}

function draw(ctx) {
  ctx.clearRect(0, 0, 1024, 512);
  const text = (key, words, {fill = '#d9b35b', bg = null, font = 'bold 46px Georgia, serif', stroke = null, align = 'center'} = {}) => {
    const [x, y, w, h] = LABELS[key];
    if (bg) {
      ctx.fillStyle = bg; ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      for (const [top, height, tint] of boardRelief(h - 4)) { ctx.fillStyle = tint; ctx.fillRect(x + 2, y + 2 + top, w - 4, height); }
    }
    ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (stroke) { ctx.lineWidth = 3; ctx.strokeStyle = stroke; ctx.strokeText(words, x + w / 2, y + h / 2 + 2, w - 16); }
    // Letters on a sign board stand off it: a soft shadow below each. Names painted on hulls stay flat.
    ctx.save();
    if (bg) { ctx.shadowColor = '#00000073'; ctx.shadowOffsetX = 1.5; ctx.shadowOffsetY = 2.5; ctx.shadowBlur = 2.5; }
    ctx.fillText(words, x + w / 2, y + h / 2 + 2, w - 16);
    ctx.restore();
  };
  text('balclutha', 'BALCLUTHA');
  text('hercules', 'HERCULES', {fill: '#e9d27a'});
  text('thayer', 'C. A. THAYER');
  text('alma', 'ALMA', {fill: '#1c1c1c'});
  text('eureka', 'EUREKA', {fill: '#1b1b1b', bg: '#f2efe4', font: 'bold 44px Arial, sans-serif'});
  text('sanFrancisco', 'SAN FRANCISCO', {font: 'bold 32px Georgia, serif'});
  text('crabStation', 'CRAB STATION', {fill: '#ffffff', bg: '#b3261e', font: 'bold 50px Arial, sans-serif'});
  text('grotto', "FISHERMAN'S GROTTO No. 9", {fill: '#ffffff', bg: '#1f4f8a', font: 'bold 40px Arial, sans-serif'});
  text('freshCrab', 'FRESH CRAB · SHRIMP COCKTAIL', {fill: '#b3261e', bg: '#f3efe2', font: 'bold 36px Arial, sans-serif'});
  text('alioto', "ALIOTO'S No. 8", {fill: '#ffffff', bg: '#1e6b45', font: 'bold 48px Georgia, serif'});
  text('chowder', 'CLAM CHOWDER IN A BREAD BOWL', {fill: '#ffffff', bg: '#2b2b2b', font: 'bold 32px Arial, sans-serif'});
  // Lamp-post banner: a blue pennant with a red crab and the district name.
  {
    const [x, y, w, h] = LABELS.wharfBanner;
    ctx.fillStyle = '#20508c'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = '#d6402b'; ctx.beginPath(); ctx.ellipse(x + w / 2, y + 62, 46, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d6402b'; ctx.lineWidth = 7;
    for (const s of [-1, 1]) for (const k of [0, 1, 2]) {
      ctx.beginPath(); ctx.moveTo(x + w / 2 + s * 36, y + 66 + k * 8); ctx.lineTo(x + w / 2 + s * (66 + k * 4), y + 80 + k * 10); ctx.stroke();
    }
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + w / 2 + s * 58, y + 34, 13, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 26px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText("FISHERMAN'S", x + w / 2, y + 122, w - 20); ctx.fillText('WHARF', x + w / 2, y + 152, w - 20);
  }
  text('cocktail', 'CRAB · $', {fill: '#ffffff', bg: '#c0392b', font: 'bold 40px Arial, sans-serif'});
  text('sourdough', 'SOURDOUGH', {fill: '#5a3a1a', bg: '#f0d9a6', font: 'bold 40px Georgia, serif'});
}

export class Labels {
  constructor() { this.pos = []; this.uv = []; }
  /** Quad a, b, c, d (bottom-left, bottom-right, top-right, top-left as seen) showing `key`. */
  add(quad, key, flip = false) {
    const [x, y, w, h] = LABELS[key];
    let uv = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]].map(([u, v]) => [u / 1024, 1 - v / 512]);
    if (flip) uv = [uv[1], uv[0], uv[3], uv[2]];
    for (const i of [0, 1, 2, 0, 2, 3]) { this.pos.push(...quad[i]); this.uv.push(...uv[i]); }
  }
  mesh(name) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const mat = new T.MeshStandardMaterial({color: 0xffffff, transparent: true, alphaTest: .4, side: T.DoubleSide, roughness: .7,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, visible: false});
    if (typeof document !== 'undefined' && document.createElement) {
      const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
      draw(canvas.getContext('2d'));
      const tex = new T.CanvasTexture(canvas); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = roleAnisotropy('sign',8);
      mat.map = tex; mat.emissiveMap = tex; mat.emissive.set(0xffffff); mat.emissiveIntensity = 0; mat.visible = true;
    }
    const mesh = new T.Mesh(g, mat); mesh.name = name; return mesh;
  }
}
