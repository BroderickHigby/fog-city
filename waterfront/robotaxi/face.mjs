// The robotaxi's head: a wide screen on its roof that looks back at whoever is after it, with two eyes and a mouth, and a turning
// sensor on top. All of it is boxes, pieces of one shape. What the eyes do is worked out here; no three.js, no DOM.
export const PARTS = 13;
const CYAN = [0.5, 3.1, 4], WHITE = [2.6, 3.4, 3.6], RED = [4.4, 0.5, 0.3], DIM = [0.1, 0.24, 0.3], SHELL = '#eef4f6', SCREEN = '#0b141a', DARK = '#1b262d';

/**
 * put(i, x, y, z, size, color, spin, tilt): piece i (x to its right, y over the roof, z back of its middle). `m`: { t, near (0 to 1: how
 * close the player is), side (-1 to 1: on which side of it), hurt (s since the last hit, or null), battery, off, lost (pieces gone) }
 */
export function drawFace(put, m) {
  const { t, battery } = m, panel = 0.52, back = 0.95, front = back + 0.09;
  put(0, 0, 0.09, 0.35, [1.36, 0.17, 1.5], SHELL);
  put(1, 0, panel, back, [1.72, 0.78, 0.14], SCREEN);
  put(2, 0, panel + 0.42, back - 0.02, [1.78, 0.08, 0.2], SHELL);
  put(3, 0, panel - 0.42, back - 0.02, [1.78, 0.08, 0.2], SHELL);
  // the ears: a hit knocks one off
  if (m.lost < 1) put(4, -0.95, panel, back - 0.06, [0.16, 0.42, 0.3], SHELL); else put(4);
  if (m.lost < 2) put(5, 0.95, panel, back - 0.06, [0.16, 0.42, 0.3], SHELL); else put(5);
  // the sensor on top turns; from the third hit on it hangs
  put(6, 0, panel + 0.62, back - 0.05, [0.5, 0.3, 0.32], DARK, m.off ? 0.4 : t * 7, m.lost > 2 ? 0.5 : 0);
  // the eyes
  const hurt = m.hurt !== null && m.hurt < 1.1, low = battery < 0.34, blink = !hurt && t % 2.9 < 0.13, x0 = 0.42, look = 0.13 * m.side;
  const color = m.off ? DIM : hurt ? RED : low && t % 0.5 < 0.16 ? DIM : m.near > 0.6 ? WHITE : CYAN;
  if (hurt) {
    for (const [k, x] of [[7, -x0], [9, x0]]) { put(k, x, panel + 0.06, front, [0.44, 0.09, 0.03], color, 0, 0.78); put(k + 1, x, panel + 0.06, front, [0.44, 0.09, 0.03], color, 0, -0.78); }
  } else {
    // (wide with fright when somebody is close, narrow when its battery is low, shut for a blink; its battery empty: two flat lines)
    const h = m.off || blink ? 0.05 : low ? 0.17 : 0.25 + 0.13 * m.near, w = 0.27 + 0.03 * m.near;
    put(7, -x0 + look, panel + 0.07, front, [w, h, 0.03], color); put(8);
    put(9, x0 + look, panel + 0.07, front, [w, h, 0.03], color); put(10);
  }
  // the mouth: a smile of three pieces that opens when it is hit
  if (hurt) { put(11, 0, panel - 0.2, front, [0.3, 0.2, 0.03], color); put(12); } else {
    put(11, look * 0.5, panel - 0.22, front, [m.off ? 0.5 : 0.34 - 0.14 * m.near, 0.06, 0.03], color); put(12);
  }
}
