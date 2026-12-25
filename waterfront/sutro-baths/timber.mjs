// Salt-gray redwood of the walkway: sixteen boards on a repeatable 4 by 4 m
// piece, drawn on a canvas. Plain data and 2D drawing, no three.js.
export const PLANKS = [0x8d7a64, 0x776550, 0x947f67, 0x6c5b49, 0x86735c, 0x7e6851, 0x998468, 0x70604d];

export function drawPlanks(c, w, h, seed = 77) {
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const rows = 16, H = h / rows;
  for (let j = 0; j < rows; j++) {
    const y = j * H, tone = PLANKS[(j * 3) % PLANKS.length];
    c.fillStyle = '#1b130d'; c.fillRect(0, y, w, H);
    c.fillStyle = '#' + tone.toString(16); c.fillRect(0, y + 2, w, H - 4);
    // Long grain, lighter where feet have raised it, dark where rain stays.
    for (let i = 0; i < 120; i++) {
      c.fillStyle = i % 3 ? '#2b1c1022' : '#d9c6a620';
      c.fillRect(random() * w * 1.3 - w * .3, y + 2 + random() * (H - 5), 40 + random() * w * .6, .6 + random() * 1.8);
    }
    for (let i = 0; i < 5; i++) {
      const x = random() * w, r = 16 + random() * 60;
      const damp = c.createRadialGradient(x, y + H / 2, 1, x, y + H / 2, r);
      damp.addColorStop(0, i % 2 ? '#2a1d1344' : '#c9b79b30'); damp.addColorStop(1, '#2a1d1300');
      c.fillStyle = damp; c.fillRect(x - r, y + 2, 2 * r, H - 4);
    }
    // Knots, checks and the butt joint with its nail heads.
    for (let i = 0; i < 2; i++) {
      const x = random() * w, ky = y + H * (.3 + .4 * random());
      c.fillStyle = '#3a2618aa'; c.beginPath(); c.ellipse(x, ky, 9 + random() * 7, 3 + random() * 3, 0, 0, 7); c.fill();
    }
    for (let i = 0; i < 3; i++) { c.fillStyle = '#1b120bcc'; c.fillRect(random() * w, y + H * random(), 30 + random() * 130, 1.4); }
    const joint = random() * w;
    c.fillStyle = '#1b130d'; c.fillRect(joint, y, 3.5, H);
    for (const x of [joint - 11, joint + 12, (joint + w / 2) % w]) for (const v of [.24, .76]) {
      c.fillStyle = '#5a321b88'; c.fillRect(x - 3, y + H * v - 2, 7, 11);
      c.fillStyle = '#241711'; c.beginPath(); c.arc(x, y + H * v, 2.7, 0, 7); c.fill();
    }
  }
}
