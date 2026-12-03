// Photo mode, pure part: the free camera (a short range round the player) and the picture filters.
// Tested by album.spec-node.mjs.

export const RANGE = Object.freeze({ ground: 14, air: 60 }); // metres the camera may go from the player
export const FOV = Object.freeze({ min: 18, max: 80, start: 50 });
export const PITCH_MAX = 1.45;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * A free camera that starts at the game camera's pose. yaw: compass bearing of the look direction
 * (radians clockwise from north, -z); pitch: up is positive. The offset is kept from the anchor
 * (the player), so the camera moves along when the car rolls on.
 */
export function startCam(eye, forward, anchor, fov = FOV.start) {
  const yaw = Math.atan2(forward[0], -forward[2]);
  const pitch = Math.asin(clamp(forward[1], -1, 1));
  return { off: [eye[0] - anchor[0], eye[1] - anchor[1], eye[2] - anchor[2]], yaw, pitch: clamp(pitch, -PITCH_MAX, PITCH_MAX), fov: clamp(fov, FOV.min, FOV.max) };
}

export const forwardOf = (cam) => [Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
export const eyeOf = (cam, anchor) => [anchor[0] + cam.off[0], anchor[1] + cam.off[1], anchor[2] + cam.off[2]];

/**
 * One step of the free camera. input: { forward, right, up (-1..1), turn, tilt (radians this step),
 * zoom (+ narrows the view, degrees this step) }. range: metres from the anchor; groundAt(x, z) gives
 * the ground height (the camera stays 0.5 m above it).
 */
export function stepCam(cam, input, dt, anchor, range, groundAt = null, speed = 6) {
  const yaw = cam.yaw + (input.turn ?? 0);
  const pitch = clamp(cam.pitch + (input.tilt ?? 0), -PITCH_MAX, PITCH_MAX);
  const fov = clamp(cam.fov - (input.zoom ?? 0), FOV.min, FOV.max);
  const s = speed * dt, sin = Math.sin(yaw), cos = Math.cos(yaw);
  const f = input.forward ?? 0, r = input.right ?? 0, u = input.up ?? 0;
  let off = [cam.off[0] + s * (sin * f + cos * r), cam.off[1] + s * u, cam.off[2] + s * (-cos * f + sin * r)];
  const d = Math.hypot(off[0], off[1], off[2]);
  if (d > range) off = off.map(v => (v * range) / d);
  if (groundAt) {
    const floor = groundAt(anchor[0] + off[0], anchor[2] + off[2]) + 0.5 - anchor[1];
    if (Number.isFinite(floor) && off[1] < floor) off[1] = floor;
  }
  return { off, yaw, pitch, fov };
}

/**
 * The filters. css: the live look on the game canvas (a CSS filter); apply: the same look drawn into
 * the saved picture's pixels (RGBA, in place). vignette: darkening of the corners, 0 to 1.
 */
export const FILTERS = Object.freeze([
  { id: 'natural', label: 'Natural', css: 'none', vignette: 0 },
  { id: 'fog', label: 'Fog City', css: 'contrast(0.86) saturate(0.72) brightness(1.06) hue-rotate(-6deg)', vignette: 0.15 },
  { id: 'golden', label: 'Golden hour', css: 'sepia(0.28) saturate(1.3) contrast(1.06) brightness(1.04)', vignette: 0.2 },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.35) brightness(0.96)', vignette: 0.35 },
  { id: 'postcard', label: '1962 postcard', css: 'sepia(0.5) saturate(1.45) contrast(0.9) brightness(1.08)', vignette: 0.3 },
]);
export const filterById = (id) => FILTERS.find(f => f.id === id) ?? FILTERS[0];

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function pixel(id, r, g, b) {
  switch (id) {
    case 'fog': {
      const l = lum(r, g, b);
      r = l + (r - l) * 0.72; g = l + (g - l) * 0.72; b = l + (b - l) * 0.72;
      return [128 + (r - 128) * 0.86 + 12, 128 + (g - 128) * 0.86 + 14, 128 + (b - 128) * 0.86 + 20];
    }
    case 'golden': {
      const c = (v) => 128 + (v - 128) * 1.06;
      return [c(r) * 1.1 + 8, c(g) * 1.02 + 3, c(b) * 0.84];
    }
    case 'noir': {
      const l = 128 + (lum(r, g, b) - 128) * 1.35 - 4;
      return [l, l, l];
    }
    case 'postcard': {
      const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
      const mix = (a, s) => a * 0.55 + s * 0.45;
      const c = (v) => 128 + (v - 128) * 0.9 + 14;
      return [c(mix(r, sr)) * 1.02, c(mix(g, sg)), c(mix(b, sb)) * 0.9];
    }
    default: return [r, g, b];
  }
}

/** Apply a filter to RGBA pixels in place (w by h). */
export function applyFilter(data, w, h, id) {
  const f = filterById(id);
  if (f.id === 'natural') return data;
  const cx = w / 2, cy = h / 2, rr = Math.hypot(cx, cy);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let [r, g, b] = pixel(f.id, data[i], data[i + 1], data[i + 2]);
      if (f.vignette) {
        const d = Math.hypot(x - cx, y - cy) / rr, k = 1 - f.vignette * Math.max(0, d - 0.45) * 1.8;
        r *= k; g *= k; b *= k;
      }
      data[i] = r; data[i + 1] = g; data[i + 2] = b; // a Uint8ClampedArray rounds and clamps
    }
  }
  return data;
}

/** The caption written on a saved picture and the file name of its download. */
export function caption(names, date, weatherLabel) {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return [names.length ? names.join(' · ') : 'San Francisco', weatherLabel, day, 'Fog City'].filter(Boolean).join('  ·  ');
}
export function fileName(names, date) {
  const slug = (names[0] ?? 'san-francisco').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const stamp = date.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return 'fog-city-' + slug + '-' + stamp + '.jpeg';
}
