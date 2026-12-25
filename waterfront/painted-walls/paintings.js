// The eight paintings, drawn in a browser canvas by make-paintings.mjs. All our own designs: flat paint with dark
// outlines, two or three tones and dry-brush light, as wall painters work. The unit is one part in 1000 of the width.
export function drawPainting(c, name, W, H) {
  let seed = [...name].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const U = W / 1000, TAU = Math.PI * 2;
  c.save(); c.scale(U, U); c.lineJoin = c.lineCap = 'round';
  const w = 1000, h = 500;
  const path = (f) => { c.beginPath(); f(); };
  const fill = (color) => { c.fillStyle = color; c.fill(); };
  const line = (color, width) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(); };
  const wash = (stops, x0 = 0, y0 = 0, x1 = 0, y1 = h) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); c.fillStyle = g; c.fillRect(0, 0, w, h); };
  const disc = (x, y, q, color) => { path(() => c.arc(x, y, q, 0, TAU)); fill(color); };
  const at = (x, y, turn, size, f) => { c.save(); c.translate(x, y); c.rotate(turn); c.scale(size, size); f(); c.restore(); };
  const rays = (x, y, n, colors, reach = 1200) => { for (let i = 0; i < n; i++) { const a = i / n * TAU; path(() => { c.moveTo(x, y); c.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach); c.lineTo(x + Math.cos(a + TAU / n) * reach, y + Math.sin(a + TAU / n) * reach); }); fill(colors[i % colors.length]); } };
  /** Dry-brush strokes inside the current clip. */
  const brush = (color, n, box, long = 40, wide = 1.2, turn = 0) => { c.strokeStyle = color; for (let i = 0; i < n; i++) { const x = box[0] + r() * box[2], y = box[1] + r() * box[3], l = long * (0.4 + r()); c.lineWidth = wide * (0.4 + r()); path(() => { c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(turn) * l / 2, y + Math.sin(turn) * l / 2 + (r() - 0.5) * 6, x + Math.cos(turn) * l, y + Math.sin(turn) * l); }); c.stroke(); } };
  /** A leaf from the origin up (-y), length 100. */
  const leaf = (dark, mid, light, ink, fat = 24, bend = 0) => {
    const side = (s) => { c.moveTo(0, 0); c.bezierCurveTo(s * fat, -20, s * fat + bend, -70, bend, -100); };
    path(() => { side(-1); c.bezierCurveTo(fat + bend, -70, fat, -20, 0, 0); }); fill(mid);
    path(() => { side(1); c.quadraticCurveTo(bend * 0.2, -50, 0, 0); }); fill(dark);
    for (let k = 1; k < 7; k++) for (const s of [-1, 1]) path(() => { const y = -12 * k - 6, x = bend * (y / 100) ** 2; c.moveTo(x, y); c.quadraticCurveTo(x + s * fat * 0.35, y - 8, x + s * fat * 0.62 * Math.sin(k / 7.4 * Math.PI), y - 15); line(s < 0 ? light : mid, 1.6); });
    path(() => { c.moveTo(0, 0); c.quadraticCurveTo(bend * 0.2, -50, bend, -100); }); line(light, 2);
    path(() => { side(-1); c.bezierCurveTo(fat + bend, -70, fat, -20, 0, 0); }); line(ink, 3);
  };
  const petal = (base, light, deep, ink, wide = 34, long = 74, notch = 8) => {
    const outline = () => { c.moveTo(0, 0); c.bezierCurveTo(-wide * 1.1, -long * 0.3, -wide, -long * 1.02, -wide * 0.3, -long); c.quadraticCurveTo(0, -long + notch, wide * 0.3, -long); c.bezierCurveTo(wide, -long * 1.02, wide * 1.1, -long * 0.3, 0, 0); };
    path(outline); fill(base); c.save(); path(outline); c.clip();
    const g = c.createRadialGradient(0, 0, 4, 0, 0, long); g.addColorStop(0, deep); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, light); c.globalAlpha = 0.85; c.fillStyle = g; c.fillRect(-wide * 1.5, -long * 1.1, wide * 3, long * 1.3); c.globalAlpha = 0.6;
    for (let k = -4; k <= 4; k++) path(() => { c.moveTo(0, 0); c.quadraticCurveTo(k * wide * 0.16, -long * 0.5, k * wide * 0.2, -long * 0.94); line(k % 2 ? deep : light, 1.3); });
    c.restore(); path(outline); line(ink, 3);
  };
  const flower = (n, args, heart, ink, layers = [1]) => { layers.forEach((s, l) => { for (let i = 0; i < n; i++) at(0, 0, (i + l * 0.5) / n * TAU, s, () => petal(...args)); }); disc(0, 0, 13, heart); for (let i = 0; i < 26; i++) { const a = r() * TAU, q = 5 + r() * 13; disc(Math.cos(a) * q, Math.sin(a) * q, 1.8, i % 3 ? ink : '#ffe9a0'); } };
  const cloud = (x, y, s, color, shade) => { const puff = (dy, col) => { path(() => { for (const [px, py, q] of [[-70, 0, 28], [-30, -18, 38], [18, -26, 44], [62, -6, 32], [95, 4, 20]]) { c.moveTo(x + px * s + q * s, y + dy + py * s); c.arc(x + px * s, y + dy + py * s, q * s, 0, TAU); } c.rect(x - 90 * s, y + dy - 4 * s, 190 * s, 28 * s); }); fill(col); }; puff(8 * s, shade); puff(0, color); };
  const hill = (y, amp, color, phase, f = 1) => { path(() => { c.moveTo(0, h); for (let x = 0; x <= w; x += 8) c.lineTo(x, y - amp * (0.6 * Math.sin(x / 150 * f + phase) + 0.4 * Math.sin(x / 61 * f + phase * 2.3))); c.lineTo(w, h); }); fill(color); };
  const INK = '#1b2030';

  if (name === 'poppies') {
    wash(['#0f5f73', '#2f9aa0', '#f3c98a']); rays(720, 215, 36, ['rgba(255,232,170,.20)', 'rgba(255,232,170,0)']);
    for (const [q, col] of [[150, '#f2a54a'], [122, '#f7bf5c'], [94, '#fbd98a']]) disc(720, 215, q, col);
    hill(400, 26, '#1f5a52', 1.2); hill(440, 18, '#174640', 3.1);
    for (let i = 0; i < 46; i++) at(r() * w, 505, (r() - 0.5) * 0.9, 1.1 + r() * 1.3, () => leaf('#1f6b4c', '#2f8f5a', '#8fd08a', '#12352f', 11, (r() - 0.5) * 60));
    const blooms = [[120, 235, 1.45], [300, 330, 1.15], [470, 205, 1.6], [610, 365, 1.05], [845, 300, 1.4], [945, 150, 0.95], [215, 110, 0.8]];
    for (const [x, y, s] of blooms) path(() => { c.moveTo(x, y); c.bezierCurveTo(x + 14, y + 90, x - 26, y + 180, x + 6, h + 10); line('#12352f', 13 * s ** 0.5); line('#3f9a5c', 7 * s ** 0.5); });
    for (const [x, y, s] of blooms) at(x, y, r() * 1.2, s, () => { flower(5, ['#f0641e', '#ffc04a', '#a82a12', '#3a1420', 46, 78, 5], '#3a1420', '#5b1c22'); });
    // A hummingbird at the great flower.
    at(612, 128, -0.28, 1.25, () => {
      path(() => { c.moveTo(-58, 12); c.quadraticCurveTo(-96, 16, -118, 21); }); line(INK, 5);
      for (const [turn, a, b] of [[-0.5, '#136b6e', '#57c7b2'], [-0.15, '#0f5560', '#3fae9e']]) at(6, -8, turn, 1, () => { for (let k = 0; k < 8; k++) at(0, 0, -0.1 + k * 0.17, 1 - k * 0.045, () => { path(() => { c.moveTo(0, 0); c.bezierCurveTo(-12, -40, -8, -92, 6, -112); c.bezierCurveTo(18, -80, 16, -34, 0, 0); }); fill(k % 2 ? a : b); line(INK, 2.2); }); });
      path(() => { c.moveTo(38, 14); c.lineTo(112, 40); c.lineTo(100, 52); c.lineTo(114, 64); c.lineTo(30, 34); }); fill('#136b6e'); line(INK, 3);
      path(() => { c.moveTo(-58, 8); c.bezierCurveTo(-54, -26, -14, -26, 4, -10); c.bezierCurveTo(40, -6, 58, 20, 52, 34); c.bezierCurveTo(14, 48, -26, 40, -40, 26); c.quadraticCurveTo(-58, 22, -58, 8); }); fill('#2fa58c'); line(INK, 3.2);
      path(() => { c.moveTo(-56, 12); c.bezierCurveTo(-40, 8, -24, 14, -10, 34); c.bezierCurveTo(-28, 38, -44, 30, -56, 12); }); fill('#d8315b');
      for (let i = 0; i < 40; i++) disc(-20 + r() * 58, -4 + r() * 30, 2.2, i % 2 ? 'rgba(210,255,190,.6)' : 'rgba(10,70,80,.5)');
      disc(-39, -1, 5, INK); disc(-41, -3, 1.8, '#fff');
    });
  }

  if (name === 'octopus') {
    wash(['#081d3f', '#0f4a73', '#127f8b']);
    for (let i = 0; i < 15; i++) { c.globalAlpha = 0.12; path(() => { c.moveTo(i * 80 - 60, 0); c.lineTo(i * 80 - 20, 0); c.lineTo(i * 95 + 60, h); c.lineTo(i * 95 - 40, h); }); fill('#aef0e4'); } c.globalAlpha = 1;
    for (let i = 0; i < 70; i++) { const x = r() * w, y = r() * h, q = 2 + r() * 9; path(() => c.arc(x, y, q, 0, TAU)); line('rgba(190,245,240,.55)', 1.6); disc(x - q * 0.3, y - q * 0.3, q * 0.22, 'rgba(230,255,255,.8)'); }
    for (let i = 0; i < 26; i++) { const x = i * 40 + r() * 20, t = 60 + r() * 150; path(() => { c.moveTo(x, h); for (let k = 0; k <= 8; k++) c.lineTo(x + Math.sin(k * 0.9 + i) * 14, h - t * k / 8); }); line('#0b3d4c', 15); line(i % 3 ? '#1d8a6f' : '#c9507a', 9); }
    const arm = (points, thick) => {
      // A tapered arm along a curve, with suckers on its inner side.
      const P = []; for (let i = 0; i + 3 < points.length; i += 3) for (let t = 0; t < 1; t += 0.02) { const m = 1 - t, q = (k) => m ** 3 * points[i][k] + 3 * m * m * t * points[i + 1][k] + 3 * m * t * t * points[i + 2][k] + t ** 3 * points[i + 3][k]; P.push([q(0), q(1)]); }
      const at2 = (i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
      const half = (i) => thick * (1 - i / P.length) ** 0.75 + 3;
      const shape = () => { P.forEach((p, i) => { const n = at2(i); c[i ? 'lineTo' : 'moveTo'](p[0] + n[0] * half(i), p[1] + n[1] * half(i)); }); for (let i = P.length - 1; i >= 0; i--) { const n = at2(i); c.lineTo(P[i][0] - n[0] * half(i), P[i][1] - n[1] * half(i)); } };
      path(shape); fill('#e2562f'); c.save(); path(shape); c.clip();
      P.forEach((p, i) => { const n = at2(i), q = half(i); disc(p[0] + n[0] * q * 0.75, p[1] + n[1] * q * 0.75, q * 0.62, '#f8b27a'); });
      P.forEach((p, i) => { const n = at2(i), q = half(i); if (i % 2 === 0) disc(p[0] - n[0] * q * 0.95, p[1] - n[1] * q * 0.95, q * 0.4, 'rgba(120,20,50,.55)'); });
      c.restore(); path(shape); line(INK, 4);
      let run = 0; P.forEach((p, i) => { if (!i) return; run += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); const q = half(i); if (run > q * 0.85) { run = 0; const n = at2(i), x = p[0] + n[0] * q * 0.55, y = p[1] + n[1] * q * 0.55; disc(x, y, q * 0.3, '#fff0d8'); path(() => c.arc(x, y, q * 0.3, 0, TAU)); line('#a3352c', 1.8); disc(x, y, q * 0.11, '#a3352c'); } });
    };
    arm([[430, 270], [330, 300], [250, 180], [160, 190], [70, 200], [40, 90], [110, 70], [170, 55], [180, 130], [130, 128]], 36);
    arm([[440, 300], [350, 400], [240, 300], [140, 360], [60, 410], [90, 480], [150, 460], [190, 445], [180, 410], [150, 420]], 38);
    arm([[570, 270], [670, 290], [720, 150], [820, 170], [920, 190], [960, 80], [890, 60], [830, 45], [820, 110], [865, 116]], 36);
    arm([[560, 300], [660, 400], [760, 300], [860, 350], [950, 400], [930, 480], [860, 470], [810, 460], [815, 415], [850, 420]], 38);
    arm([[470, 320], [440, 420], [350, 400], [330, 460], [320, 500], [380, 510], [395, 480]], 34);
    arm([[535, 320], [560, 420], [650, 400], [670, 460], [680, 500], [620, 510], [608, 480]], 34);
    const head = () => { c.moveTo(425, 300); c.bezierCurveTo(395, 250, 440, 240, 415, 190); c.bezierCurveTo(370, 70, 450, 22, 505, 22); c.bezierCurveTo(565, 22, 640, 70, 590, 190); c.bezierCurveTo(565, 240, 610, 250, 580, 300); c.bezierCurveTo(560, 350, 445, 350, 425, 300); };
    path(head); fill('#e2562f'); c.save(); path(head); c.clip(); disc(450, 90, 120, 'rgba(250,170,100,.45)'); disc(610, 210, 90, 'rgba(120,20,50,.45)'); for (let i = 0; i < 60; i++) disc(400 + r() * 210, 30 + r() * 180, 2 + r() * 8, r() < 0.5 ? 'rgba(255,205,140,.55)' : 'rgba(150,30,50,.4)'); c.restore(); path(head); line(INK, 5);
    for (const x of [462, 548]) { path(() => c.ellipse(x, 246, 27, 21, 0, 0, TAU)); fill('#ffe7a6'); line(INK, 4); path(() => c.ellipse(x, 247, 17, 6.5, 0, 0, TAU)); fill(INK); disc(x - 9, 239, 4, '#fff'); }
  }

  if (name === 'fog') {
    // A red bridge in the evening fog, in bands of flat color.
    wash(['#1f2a55', '#6b3f78', '#e0705a', '#f8c074']); rays(500, 300, 48, ['rgba(255,220,150,.16)', 'rgba(255,220,150,0)']);
    for (const [q, col] of [[135, '#f79a4d'], [112, '#fbb65b'], [88, '#fdd27c'], [62, '#fee7a8']]) disc(500, 262, q, col);
    hill(330, 34, '#7a3f6b', 0.4); hill(362, 26, '#56305f', 2.2);
    const deck = (x) => 318 - 16 * (1 - ((x - 500) / 500) ** 2), towers = [240, 760], RED = '#d8432b', DARK = '#7d1f26';
    const cable = (x) => { if (x < 240) return 78 + (240 - x) * 0.95; if (x > 760) return 78 + (x - 760) * 0.95; return 78 + 206 * (1 - ((x - 500) / 260) ** 2); };
    for (let x = 8; x < w; x += 15.5) if (cable(x) < deck(x)) path(() => { c.moveTo(x, cable(x)); c.lineTo(x, deck(x)); line(DARK, 2); });
    for (const [col, wide] of [[DARK, 11], [RED, 6]]) path(() => { for (let x = 0; x <= w; x += 5) c[x ? 'lineTo' : 'moveTo'](x, cable(x)); line(col, wide); });
    path(() => { for (let x = 0; x <= w; x += 10) c[x ? 'lineTo' : 'moveTo'](x, deck(x)); for (let x = w; x >= 0; x -= 10) c.lineTo(x, deck(x) + 20); }); fill(RED); line(DARK, 4);
    for (let x = 0; x < w; x += 20) path(() => { c.moveTo(x, deck(x) + 18); c.lineTo(x + 10, deck(x) + 3); c.lineTo(x + 20, deck(x) + 18); line(DARK, 2); });
    for (const x of towers) { for (const s of [-1, 1]) { path(() => { c.moveTo(x + s * 36 - 11, 470); c.lineTo(x + s * 29 - 8, 58); c.lineTo(x + s * 29 + 8, 58); c.lineTo(x + s * 36 + 11, 470); }); fill(RED); line(DARK, 4); path(() => { c.moveTo(x + s * 29 - 3, 66); c.lineTo(x + s * 36 - 4, 460); line('#f47a4e', 4); }); } for (const y of [64, 122, 186, 254]) { path(() => c.rect(x - 28, y, 56, 24)); fill(RED); line(DARK, 4); for (let k = 0; k < 5; k++) path(() => { c.moveTo(x - 20 + k * 10, y + 4); c.lineTo(x - 20 + k * 10, y + 20); line(DARK, 2); }); } }
    const roll = (y, s, a, b, n) => { for (let i = 0; i < n; i++) cloud(i / n * 1100 - 20 + r() * 40, y + r() * 22, s * (0.8 + r() * 0.5), a, b); };
    roll(372, 0.9, '#f3b9a0', '#c9788a', 9); roll(418, 1.05, '#f6d6c4', '#c98fa6', 9); roll(462, 1.2, '#fbeee2', '#b48bb4', 9); roll(505, 1.3, '#e9d3e2', '#8d73ad', 9);
    for (const [x, y, s] of [[380, 120, 1], [430, 98, 0.8], [640, 140, 1.1], [600, 112, 0.7]]) path(() => { c.moveTo(x - 20 * s, y - 6 * s); c.quadraticCurveTo(x - 8 * s, y - 12 * s, x, y); c.quadraticCurveTo(x + 8 * s, y - 12 * s, x + 20 * s, y - 6 * s); line(INK, 4 * s); });
  }

  if (name === 'marigolds') {
    wash(['#3a1658', '#7b1f6b', '#c22e63']);
    for (let i = 0; i < 9; i++) { path(() => c.arc(500, 560, 130 + i * 62, Math.PI, TAU)); line(['#f2a03a', '#e4572e', '#1d9a94', '#f7d25c'][i % 4], 16); path(() => c.arc(500, 560, 130 + i * 62, Math.PI, TAU)); line('rgba(40,10,60,.35)', 2.5); }
    for (let i = 0; i < 30; i++) at(r() * w, 380 + r() * 130, (r() - 0.5) * 2.2, 1 + r() * 0.6, () => leaf('#0f5a4a', '#1d8463', '#8be0a0', '#1a0f2e', 20, 14));
    const marigold = (x, y, s, a, b, d) => at(x, y, r() * 6, s, () => { for (let l = 0; l < 6; l++) { const q = 78 - l * 13, n = 17 - l * 2; for (let i = 0; i < n; i++) at(0, 0, (i + l * 0.5) / n * TAU, 1, () => { path(() => { c.moveTo(0, 0); c.quadraticCurveTo(-q * 0.27, -q * 0.7, -q * 0.17, -q); c.quadraticCurveTo(-q * 0.08, -q * 0.9, 0, -q * 1.03); c.quadraticCurveTo(q * 0.08, -q * 0.9, q * 0.17, -q); c.quadraticCurveTo(q * 0.27, -q * 0.7, 0, 0); }); fill([d, a, b][(l + i) % 2 + (l > 3 ? 1 : 0)]); line('#4a1220', 2); }); } disc(0, 0, 8, '#ffe9a0'); });
    for (const [x, y, s] of [[90, 330, 1.2], [270, 400, 1.35], [470, 350, 1.05], [660, 410, 1.4], [850, 350, 1.2], [965, 440, 1.0], [165, 470, 0.9], [385, 480, 0.8], [770, 480, 0.8]]) marigold(x, y, s, '#f58a1f', '#ffc53d', '#d9541e');
    const butterfly = (x, y, turn, s) => at(x, y, turn, s, () => {
      for (const m of [-1, 1]) { c.save(); c.scale(m, 1);
        const upper = () => { c.moveTo(4, -6); c.bezierCurveTo(24, -78, 104, -98, 116, -76); c.bezierCurveTo(124, -44, 76, 2, 6, 8); }, lower = () => { c.moveTo(4, 6); c.bezierCurveTo(60, 2, 88, 30, 72, 58); c.bezierCurveTo(52, 82, 14, 54, 4, 16); };
        for (const [f, col] of [[lower, '#f2851d'], [upper, '#f79a24']]) { path(f); fill(col); c.save(); path(f); c.clip(); for (let k = 0; k < 6; k++) path(() => { c.moveTo(4, 2); const a = -1.25 + k * 0.42; c.quadraticCurveTo(50 * Math.cos(a) + 6, 50 * Math.sin(a) - 6, 130 * Math.cos(a), 130 * Math.sin(a)); line('#1a0f1e', 5); }); path(f); line('#1a0f1e', 22); c.restore(); path(f); line('#1a0f1e', 5); }
        for (let k = 0; k < 9; k++) { disc(112 - k * 9, -80 + k * k * 1.0 + (k > 4 ? 8 : 0), 2.6, '#fff4dc'); if (k < 6) disc(74 - k * 7, 50 + k * 3 - (k > 3 ? 4 : 0), 2.4, '#fff4dc'); }
        path(() => { c.moveTo(2, -26); c.quadraticCurveTo(10, -52, 24, -58); line('#1a0f1e', 3); }); c.restore(); }
      path(() => c.ellipse(0, 4, 6, 32, 0, 0, TAU)); fill('#1a0f1e'); });
    butterfly(300, 165, -0.25, 1.35); butterfly(690, 130, 0.35, 1.5); butterfly(500, 70, 0.05, 0.75); butterfly(905, 190, -0.4, 0.85); butterfly(80, 120, 0.5, 0.8);
  }

  if (name === 'heron') {
    wash(['#0d2b3e', '#1c5a63', '#7fb8a0', '#f0dca0']); disc(705, 170, 118, '#f6e7b4'); disc(705, 170, 100, '#fdf3cf');
    for (let i = 0; i < 5; i++) hill(330 + i * 26, 12, ['#4f8f86', '#3b7a78', '#2a6469', '#1d4f59', '#133d49'][i], i * 1.7, 1.4);
    for (let i = 0; i < 60; i++) { const y = 350 + r() * 145, x = r() * w, l = 30 + r() * 110; path(() => { c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y + 4, x + l, y); line(r() < 0.5 ? 'rgba(246,231,180,.55)' : 'rgba(10,40,55,.4)', 2.5); }); }
    const reed = (x, t, lean, col) => { path(() => { c.moveTo(x, h + 5); c.quadraticCurveTo(x + lean * 0.2, h - t * 0.6, x + lean, h - t); line('#0c2a30', 9); line(col, 5); }); at(x + lean, h - t, lean / 260, 1, () => { path(() => c.ellipse(0, -20, 8, 30, 0, 0, TAU)); fill('#7a4426'); line('#2b1512', 3); }); };
    for (let i = 0; i < 17; i++) reed(20 + i * 12 + r() * 14, 170 + r() * 230, (r() - 0.35) * 90, '#5f9a55');
    for (let i = 0; i < 13; i++) reed(850 + i * 13 + r() * 10, 130 + r() * 210, (r() - 0.65) * 90, '#6da85a');
    // The bird.
    for (const [x, k] of [[468, 0], [508, 26]]) path(() => { c.moveTo(x, 330); c.lineTo(x + 10 + k, 405); c.lineTo(x - 2 + k, 478); c.moveTo(x - 2 + k, 478); c.lineTo(x + 26 + k, 486); line(INK, 10); line('#d99a4a', 5); });
    path(() => { c.moveTo(560, 268); c.bezierCurveTo(640, 150, 505, 178, 552, 92); line(INK, 38); line('#dfe8ea', 30); });
    path(() => { c.moveTo(566, 262); c.bezierCurveTo(630, 160, 512, 178, 548, 108); line('#7c93a6', 5); });
    path(() => { c.moveTo(600, 252); c.bezierCurveTo(560, 186, 420, 214, 340, 356); c.bezierCurveTo(420, 370, 560, 360, 600, 300); c.quadraticCurveTo(612, 274, 600, 252); }); fill('#7e9cb4'); line(INK, 5);
    for (let k = 0; k < 11; k++) path(() => { const x = 556 - k * 13; c.moveTo(x, 236 + k * 5); c.bezierCurveTo(x - 50, 252 + k * 8, x - 90, 300 + k * 6, x - 116 + k * 3, 344 + k * 2); c.bezierCurveTo(x - 60, 338, x - 18, 300, x, 236 + k * 5); fill(['#49657f', '#5f7d97', '#8fabc0'][k % 3]); line('#26394d', 2.4); });
    path(() => { c.moveTo(538, 74); c.bezierCurveTo(560, 54, 598, 62, 606, 82); c.lineTo(728, 104); c.lineTo(604, 104); c.bezierCurveTo(580, 116, 544, 112, 538, 74); }); fill('#eef3f3'); line(INK, 4.5);
    path(() => { c.moveTo(606, 82); c.lineTo(730, 104); c.lineTo(604, 104); }); fill('#e2a13f'); line(INK, 4);
    path(() => { c.moveTo(594, 72); c.bezierCurveTo(560, 58, 520, 70, 446, 116); c.bezierCurveTo(510, 98, 556, 92, 594, 84); }); fill(INK); disc(584, 86, 7, '#ffd34d'); disc(585, 86, 3.6, INK);
  }

  if (name === 'whale') {
    wash(['#0b1238', '#1b2f6b', '#2f5fa0', '#e9a07a']);
    for (let i = 0; i < 170; i++) disc(r() * w, r() * 300, 0.8 + r() * 2, `rgba(255,245,215,${0.35 + r() * 0.65})`);
    for (let i = 0; i < 5; i++) path(() => { c.moveTo(0, 60 + i * 28); c.bezierCurveTo(300, -20 + i * 30, 620, 190 + i * 16, w, 40 + i * 30); line(`rgba(150,190,240,${0.10 + i * 0.03})`, 14); });
    disc(165, 120, 58, '#fdf0c8'); disc(188, 108, 50, '#1a2a63');
    const body = () => { c.moveTo(232, 452); c.bezierCurveTo(300, 250, 440, 92, 640, 62); c.bezierCurveTo(712, 52, 772, 84, 774, 122); c.bezierCurveTo(772, 176, 706, 214, 640, 262); c.bezierCurveTo(560, 322, 500, 396, 470, 470); };
    path(body); fill('#20386f'); c.save(); path(body); c.clip();
    path(() => { c.moveTo(774, 130); c.bezierCurveTo(690, 150, 560, 232, 420, 480); c.lineTo(520, 490); c.bezierCurveTo(600, 330, 760, 250, 790, 150); }); fill('#e9eef2');
    for (let k = 0; k < 9; k++) path(() => { c.moveTo(772 - k * 3, 134 + k * 9); c.bezierCurveTo(690 - k * 2, 158 + k * 12, 570 + k * 4, 246 + k * 14, 446 + k * 10, 484); line('#6f86ab', 3); });
    brush('rgba(140,180,230,.5)', 120, [280, 70, 420, 330], 60, 2.2, -0.9); for (let i = 0; i < 30; i++) disc(640 + r() * 120, 66 + r() * 44, 2.5 + r() * 3, '#5f7fb5');
    c.restore(); path(body); line('#0a1030', 6);
    path(() => { c.moveTo(560, 250); c.bezierCurveTo(630, 300, 720, 300, 800, 256); c.bezierCurveTo(770, 334, 640, 372, 520, 312); }); fill('#2f4f8d'); line('#0a1030', 5);
    path(() => { c.moveTo(572, 262); c.bezierCurveTo(640, 306, 712, 306, 780, 270); line('#9fc0ea', 4); }); disc(640, 166, 8, '#0a1030'); disc(637, 163, 2.6, '#fff');
    const wave = (y, a, b, amp, step, ph) => { path(() => { c.moveTo(-20, h + 10); c.lineTo(-20, y); for (let x = -20 + ph; x < w + step; x += step) { c.bezierCurveTo(x + step * 0.2, y - amp * 0.2, x + step * 0.45, y - amp, x + step * 0.7, y - amp); c.bezierCurveTo(x + step * 0.95, y - amp, x + step * 0.9, y - amp * 0.35, x + step * 0.72, y - amp * 0.45); c.bezierCurveTo(x + step * 0.8, y - amp * 0.05, x + step * 0.95, y, x + step, y); } c.lineTo(w + 20, h + 10); }); fill(a); line(b, 5); };
    wave(420, '#1f78a0', '#dff3f0', 52, 170, 0); wave(456, '#155a86', '#bfe6e8', 46, 140, -60); wave(492, '#0d3f69', '#8fd0dc', 40, 120, -20);
    for (let i = 0; i < 120; i++) { const a = -Math.PI * r(), q = 40 + r() * 170; disc(350 + Math.cos(a) * q * 1.3, 420 + Math.sin(a) * q * 0.55, 1.5 + r() * 6, i % 3 ? '#eaf8f5' : '#9fd8e4'); }
  }

  if (name === 'cactus') {
    wash(['#e8543f', '#f38a4c', '#fbc56d', '#fde6a6']); for (const [q, col] of [[205, '#f9b04f'], [170, '#fcd071'], [132, '#fee79c']]) disc(330, 300, q, col);
    hill(330, 44, '#b8453f', 2.5, 0.8); hill(376, 30, '#8a2f45', 0.6); hill(425, 20, '#5a2142', 4);
    const pad = (x, y, turn, s, tone) => at(x, y, turn, s, () => { path(() => { c.moveTo(-10, 0); c.bezierCurveTo(-66, -40, -58, -128, 0, -134); c.bezierCurveTo(58, -128, 66, -40, 10, 0); }); fill(['#1f7d62', '#2b9a72', '#17644f'][tone]); line('#0d2f33', 5); path(() => { c.moveTo(-34, -40); c.bezierCurveTo(-46, -80, -34, -112, -8, -122); line('rgba(180,240,180,.7)', 6); }); for (let i = 0; i < 5; i++) for (let k = 0; k < 4; k++) { const px = (k - 1.5) * 21 + (i % 2) * 8 - 4, py = -24 - i * 22; if ((px / 46) ** 2 + ((py + 70) / 62) ** 2 > 0.8) continue; for (const a of [-0.6, 0, 0.6]) path(() => { c.moveTo(px, py); c.lineTo(px + Math.sin(a) * 9, py - Math.cos(a) * 9); line('#fbeec0', 2); }); } });
    const bloom = (x, y, s, args) => at(x, y, (r() - 0.5) * 0.5, s, () => { for (const a of [-1.1, 1.1, -0.65, 0.65, -0.25, 0.25]) at(0, 0, a, 0.6, () => petal(...args)); });
    const PINK = ['#e6397c', '#ffc2d4', '#8d1550', '#3d0d33', 22, 72, 2], GOLD = ['#ffd23e', '#fff3b0', '#d9761e', '#5a2418', 22, 70, 2];
    pad(560, 505, -0.1, 1.45, 2); pad(520, 330, -0.5, 1.15, 0); pad(610, 325, 0.45, 1.2, 1); pad(445, 200, -0.7, 0.9, 1); pad(545, 238, 0.18, 0.8, 2); pad(690, 200, 0.35, 0.95, 0);
    pad(860, 510, 0.12, 1.25, 1); pad(905, 360, 0.6, 0.95, 2); pad(840, 352, -0.25, 1.05, 0); pad(100, 512, 0, 1.15, 0); pad(150, 380, 0.5, 0.85, 1); pad(70, 372, -0.35, 0.9, 2);
    for (const [x, y, s, g] of [[378, 118, 0.95, 0], [564, 136, 0.85, 1], [726, 82, 1.0, 0], [972, 254, 0.8, 1], [810, 218, 0.9, 0], [200, 282, 0.8, 1], [34, 264, 0.8, 0], [620, 186, 0.7, 0]]) bloom(x, y, s, g ? GOLD : PINK);
    for (let i = 0; i < 9; i++) at(40 + i * 118 + r() * 30, 512, 0, 0.72 + r() * 0.4, () => { for (let k = -4; k <= 4; k++) at(0, 0, k * 0.3, 1, () => leaf('#2b6f7d', '#4fa3a5', '#c5efe0', '#0d2f33', 13, 0)); });
  }

  if (name === 'hills') {
    // Rows of houses on folded hills under a big striped sun.
    wash(['#0e6e8c', '#58b3b0', '#f7e2ae']);
    for (let i = 0; i < 7; i++) { path(() => c.arc(240, 250, 190 - i * 27, 0, TAU)); fill(['#e8452f', '#f26a35', '#f7913d', '#fab14c', '#fccb66', '#fde08c', '#fef1bd'][i]); }
    cloud(610, 90, 0.8, '#fbf3df', '#a5d3cb'); cloud(860, 140, 1.0, '#fbf3df', '#a5d3cb'); cloud(60, 70, 0.6, '#fbf3df', '#a5d3cb');
    const colors = ['#e4572e', '#f2b134', '#2a9d8f', '#d8497c', '#f4ead2', '#5a6fc0', '#8ac26a', '#f28c8c'], ridge = (y, amp, ph, f) => (x) => y - amp * Math.sin(x / 170 * f + ph) - amp * 0.35 * Math.sin(x / 70 * f + ph * 2);
    const row = (y, amp, ph, f, s, ground, shade) => { const g = ridge(y, amp, ph, f); let x = -10; let k = Math.floor(r() * 8);
      while (x < w + 10) { const wide = (34 + r() * 12) * s, tall = (66 + r() * 30) * s, x0 = x, foot = Math.max(g(x0), g(x0 + wide)) + 14 * s, top = Math.min(g(x0), g(x0 + wide)) - tall, col = colors[k++ % colors.length];
        const roof = r(); path(() => { c.moveTo(x0, foot); c.lineTo(x0, top); if (roof < 0.6) c.lineTo(x0 + wide / 2, top - 22 * s); c.lineTo(x0 + wide, top); c.lineTo(x0 + wide, foot); c.closePath(); }); fill(col); c.save(); c.globalAlpha = 0.22; path(() => c.rect(x0 + wide * 0.7, top, wide * 0.3, foot - top)); fill('#1b2030'); c.restore();
        path(() => { c.moveTo(x0, foot); c.lineTo(x0, top); if (roof < 0.6) c.lineTo(x0 + wide / 2, top - 22 * s); c.lineTo(x0 + wide, top); c.lineTo(x0 + wide, foot); }); line(INK, 3 * s);
        // Bay window and door.
        path(() => c.rect(x0 + wide * 0.14, top + 8 * s, wide * 0.44, 40 * s)); fill('#fbf3df'); line(INK, 2.2 * s); for (const v of [13, 31]) for (const q of [0.19, 0.39]) { path(() => c.rect(x0 + wide * q, top + v * s, wide * 0.14, 12 * s)); fill('#1f4f6b'); } path(() => c.rect(x0 + wide * 0.68, foot - 34 * s, wide * 0.2, 24 * s)); fill(INK); x += wide; }
      path(() => { c.moveTo(-10, h + 5); for (let q = -10; q <= w + 10; q += 8) c.lineTo(q, g(q) + 4); c.lineTo(w + 10, h + 5); }); fill(ground); line(INK, 4 * s); c.save(); c.clip(); for (let i = 1; i < 5; i++) path(() => { for (let q = -10; q <= w + 10; q += 8) c[q < 0 ? 'moveTo' : 'lineTo'](q, g(q) + 4 + i * 17 * s); line(shade, 6 * s); }); c.restore(); };
    row(300, 40, 0.3, 1, 0.8, '#3f8f6a', '#5fb37f'); row(392, 34, 2.4, 1.1, 1.05, '#2a7560', '#43967a'); row(490, 24, 4.4, 1.0, 1.35, '#1c5a50', '#2f7f6b');
  }
  c.restore();
  // Paint on a wall: roller marks and specks, very light.
  c.save(); c.globalAlpha = 0.018; for (let i = 0; i < 90; i++) { c.fillStyle = r() < 0.5 ? '#fff' : '#000'; c.fillRect(r() * W, 0, (4 + r() * 40) * U, H); } c.restore();
}
