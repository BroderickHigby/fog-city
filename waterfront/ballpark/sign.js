// Gate marquee lettering: plain capitals in a generic bold face on a transparent canvas, warm
// gold with a red rim like the plaza marquee. The landmark's name only; no logo, emblem or
// team mark is drawn (owner decision of 2026-10-26: real landmark labels, no copied marks).
import * as T from 'three';

export const DEFAULT_SIGN_TEXT = 'ORACLE PARK';

/** Canvas texture of `text`, 2048 x 256, letters filling the height. */
export function signTexture(text = DEFAULT_SIGN_TEXT) {
  const w = 2048, h = 256;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const label = String(text ?? '').toUpperCase().slice(0, 24);
  let size = 210;
  g.font = `700 ${size}px "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif`;
  const fit = (w - 60) / Math.max(1, g.measureText(label).width);
  if (fit < 1) { size = Math.floor(size * fit); g.font = `700 ${size}px "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.085; g.strokeStyle = '#9f3626'; g.strokeText(label, w / 2, h / 2 + 6);
  const fill=g.createLinearGradient(0,38,0,h-32);fill.addColorStop(0,'#ffe0ac');fill.addColorStop(.55,'#e5b16e');fill.addColorStop(1,'#ba7643');
  g.fillStyle = fill; g.fillText(label, w / 2, h / 2 + 6);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  t.name = 'ballpark-sign';
  return t;
}
