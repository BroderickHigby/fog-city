// Gate marquee lettering on a transparent canvas: orange-red slab capitals with a pale rim, as the
// park's own signs (owner's ruling of 2026-11-30: real names and marks are allowed). The team band
// under it, the tower letters and the roof sign are in the landmark model (public/models/oracle-park.glb).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

export const DEFAULT_SIGN_TEXT = 'ORACLE PARK';

/** Canvas texture of `text`, 2048 x 256, letters filling the height. */
export function signTexture(text = DEFAULT_SIGN_TEXT) {
  const w = 2048, h = 256;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const label = String(text ?? '').toUpperCase().slice(0, 24);
  // Orange-red slab capitals with a pale tube round each letter, as on the park's signs. The ribbon is
  // taller than the letters are wide (2048 x 256 on a 15 x 2.6 m band), so a wide slab face is used.
  const face = '"Superclarendon", "Rockwell", "Roboto Slab", Georgia, serif';
  let size = 196;
  g.font = `700 ${size}px ${face}`;
  const fit = (w - 70) / Math.max(1, g.measureText(label).width);
  if (fit < 1) { size = Math.floor(size * fit); g.font = `700 ${size}px ${face}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.09; g.strokeStyle = '#ffd696'; g.strokeText(label, w / 2, h / 2 + 6);
  g.fillStyle = '#e84a1c'; g.fillText(label, w / 2, h / 2 + 6);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = roleAnisotropy('sign',8);
  t.name = 'ballpark-sign';
  return t;
}
