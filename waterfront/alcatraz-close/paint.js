// Alcatraz close detail: the textures, painted at load time on canvases (no image files).
//   concrete  weathered cream cellhouse concrete: mottling, rain streaks, peeling paint, cracks
//   windows   four tall steel-sash windows with bars (three day variants and a lit one) and a glow mask
//   tower     the occupation words round the water tower, red house paint with runs (1969, repainted 2012)
//   sign      the dock panel on Building 64: "Indians Welcome", the United States Penitentiary board,
//             "Indian Land" (Commons: AlcatrazIndiansWelcom.jpg, Tour at Alcatraz Island.jpg)
// A fixed seed makes every load paint the same picture.

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
const HAND = '"Arial Black", "Helvetica Neue", Impact, sans-serif';
const STENCIL = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const PAINT_RED = '#a3221c';

/** Draw at x and at x +- size, so the tile repeats without a seam. */
function wrap(size, x, y, draw) { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy); }

/** 1024 px for 8 m of wall: weathered cream concrete that tiles. Also returns a bump picture. In steps (air-perf/steps.mjs). */
export function* concreteSteps(seed = 3) {
  const N = 1024, r = rng(seed), [c, g] = canvas(N, N), [b, bg] = canvas(N, N);
  g.fillStyle = '#c9bfa7'; g.fillRect(0, 0, N, N);
  bg.fillStyle = '#808080'; bg.fillRect(0, 0, N, N);
  // Broad mottling: grey-green damp, warm stains, pale sun-bleached patches.
  for (let k = 0; k < 140; k++) {
    const x = r() * N, y = r() * N, rad = 40 + 200 * r();
    const tone = r() < .45 ? 'rgba(95,90,78,' : r() < .6 ? 'rgba(150,120,85,' : 'rgba(232,226,210,';
    const a = .08 + .14 * r();
    wrap(N, x, y, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, tone + a + ')'); gr.addColorStop(1, tone + '0)');
      g.fillStyle = gr; g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
    if (k % 20 === 19) yield;
  }
  // Rain streaks: thin dark runs down the wall, heavier near the top.
  for (let k = 0; k < 420; k++) {
    const x = r() * N, y = r() * N, len = 60 + 380 * r(), wd = 1 + 7 * r() * r(), a = .08 + .24 * r();
    wrap(N, x, y, (px, py) => {
      const gr = g.createLinearGradient(px, py, px, py + len);
      gr.addColorStop(0, `rgba(70,64,55,${a})`); gr.addColorStop(1, 'rgba(70,64,55,0)');
      g.fillStyle = gr; g.fillRect(px, py, wd, len);
    });
    if (k % 140 === 139) yield;
  }
  // Peeling paint: pale flakes with a dark rim, and the bump picture takes them as low ridges.
  for (let k = 0; k < 90; k++) {
    const x = r() * N, y = r() * N, rad = 4 + 22 * r();
    wrap(N, x, y, (px, py) => {
      g.beginPath();
      for (let q = 0; q < 9; q++) { const a = q / 9 * Math.PI * 2, rr = rad * (.6 + .7 * r()); g.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr * .7); }
      g.closePath();
      g.fillStyle = 'rgba(170,160,140,.75)'; g.fill();
      g.strokeStyle = 'rgba(80,72,60,.5)'; g.lineWidth = 1.5; g.stroke();
      bg.fillStyle = 'rgba(70,70,70,.6)'; bg.beginPath(); bg.arc(px, py, rad * .8, 0, Math.PI * 2); bg.fill();
    });
  }
  yield;
  // Grain and pitting.
  for (let k = 0; k < 26000; k++) {
    const x = r() * N, y = r() * N, v = r();
    g.fillStyle = v < .5 ? `rgba(60,55,48,${.06 + .1 * r()})` : `rgba(245,240,228,${.05 + .08 * r()})`;
    g.fillRect(x, y, 1 + 2 * r(), 1 + 2 * r());
    bg.fillStyle = v < .5 ? 'rgba(40,40,40,.35)' : 'rgba(200,200,200,.25)';
    bg.fillRect(x, y, 1 + 2 * r(), 1 + 2 * r());
    if (k % 6500 === 6499) yield;
  }
  // Hairline cracks.
  g.strokeStyle = 'rgba(60,54,46,.55)'; bg.strokeStyle = 'rgba(20,20,20,.8)';
  for (let k = 0; k < 18; k++) {
    let x = r() * N, y = r() * N;
    g.lineWidth = bg.lineWidth = 1 + r();
    g.beginPath(); bg.beginPath(); g.moveTo(x, y); bg.moveTo(x, y);
    for (let q = 0; q < 8; q++) { x += (r() - .5) * 40; y += 10 + 30 * r(); g.lineTo(x, y); bg.lineTo(x, y); }
    g.stroke(); bg.stroke();
  }
  // Board-formed concrete: faint horizontal lift lines every 0.6 m.
  for (let y = 0; y < N; y += 77) { g.fillStyle = 'rgba(90,84,72,.10)'; g.fillRect(0, y, N, 2); bg.fillStyle = 'rgba(30,30,30,.5)'; bg.fillRect(0, y, N, 2); }
  return { color: c, bump: b };
}

/**
 * Four tall cellhouse windows side by side, each 256 x 1024 px for 2.6 m x 8.4 m: a dark steel
 * frame, sash of 5 x 14 panes (some clouded, some missing, some catching the sky), and the
 * heavy vertical bars. Variant 3 is a window with a light on behind it. Also a glow mask.
 */
export function paintWindows(seed = 5) {
  const W = 1024, H = 1024, r = rng(seed), [c, g] = canvas(W, H), [m, mg] = canvas(W, H);
  mg.fillStyle = '#000'; mg.fillRect(0, 0, W, H);
  for (let v = 0; v < 4; v++) {
    const x0 = v * 256, lit = v === 3;
    g.fillStyle = '#3d403f'; g.fillRect(x0, 0, 256, H);
    const cols = 5, rows = 14, fx = 12, fy = 12, pw = (256 - 2 * fx) / cols, ph = (H - 2 * fy) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = x0 + fx + i * pw, y = fy + j * ph, t = r();
      let col;
      if (t < .07) col = '#111315';                                   // a missing pane: the dark cell block
      else if (t < .3) col = `rgb(${120 + 40 * r() | 0},${128 + 40 * r() | 0},${132 + 40 * r() | 0})`;   // sky in the glass
      else if (t < .42) col = `rgb(${150 + 30 * r() | 0},${150 + 30 * r() | 0},${140 + 25 * r() | 0})`;   // clouded, painted over
      else col = `rgb(${58 + 34 * r() | 0},${66 + 34 * r() | 0},${72 + 34 * r() | 0})`;
      g.fillStyle = col; g.fillRect(x, y, pw, ph);
      // A soft highlight across the top of each pane.
      const gr = g.createLinearGradient(x, y, x, y + ph);
      gr.addColorStop(0, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(0,0,0,.12)');
      g.fillStyle = gr; g.fillRect(x, y, pw, ph);
      if (lit) { mg.fillStyle = r() < .06 ? '#6a4a20' : '#ffd9a0'; mg.fillRect(x, y, pw, ph); }
    }
    // Sash: muntins between the panes.
    g.fillStyle = '#8d8f89';
    for (let i = 0; i <= cols; i++) g.fillRect(x0 + fx + i * pw - 5, 0, 10, H);
    for (let j = 0; j <= rows; j++) g.fillRect(x0, fy + j * ph - 5, 256, 10);
    g.fillStyle = 'rgba(40,40,40,.5)';
    for (let j = 0; j <= rows; j++) g.fillRect(x0, fy + j * ph + 3, 256, 3);   // shadow under each glazing bar
    // Heavy bars on the centre line of each pane column and at each muntin: dark with a lit edge.
    for (let i = 0; i < cols * 2 + 1; i++) {
      const x = x0 + fx + i * pw / 2 - 4;
      g.fillStyle = '#34373a'; g.fillRect(x, 0, 8, H);
      g.fillStyle = 'rgba(205,205,195,.6)'; g.fillRect(x + 1, 0, 2, H);
      mg.fillStyle = '#000'; mg.fillRect(x, 0, 8, H);
    }
    // Two flat cross straps.
    for (const y of [H * .34, H * .67]) { g.fillStyle = '#2b2d2f'; g.fillRect(x0, y - 7, 256, 14); mg.fillStyle = '#000'; mg.fillRect(x0, y - 7, 256, 14); }
    // Rust bleeding from the frame.
    for (let k = 0; k < 14; k++) {
      const x = x0 + r() * 256, y = r() * H, len = 30 + 140 * r();
      const gr = g.createLinearGradient(x, y, x, y + len);
      gr.addColorStop(0, 'rgba(120,70,40,.5)'); gr.addColorStop(1, 'rgba(120,70,40,0)');
      g.fillStyle = gr; g.fillRect(x, y, 3 + 4 * r(), len);
    }
    g.fillStyle = '#2a2c2c'; g.fillRect(x0, 0, 256, fy); g.fillRect(x0, H - fy, 256, fy); g.fillRect(x0, 0, fx, H); g.fillRect(x0 + 256 - fx, 0, fx, H);
  }
  return { color: c, glow: m };
}

/** One hand-painted letter run: each letter a little tilted and uneven, with paint runs. */
function brush(g, text, x, y, size, r, { colour = PAINT_RED, spacing = .08, drips = .25, maxWidth = Infinity } = {}) {
  g.font = `900 ${size}px ${HAND}`;
  g.textBaseline = 'alphabetic';
  const widths = [...text].map((ch) => g.measureText(ch).width + size * spacing);
  let total = widths.reduce((a, b) => a + b, 0);
  const squeeze = Math.min(1, maxWidth / total);
  let cx = x - total * squeeze / 2;
  [...text].forEach((ch, k) => {
    const s = 1 + (r() - .5) * .14, rot = (r() - .5) * .09, dy = (r() - .5) * size * .1;
    g.save(); g.translate(cx + widths[k] * squeeze / 2, y + dy); g.rotate(rot); g.scale(squeeze * s, s);
    g.fillStyle = colour; g.globalAlpha = .88 + .12 * r();
    g.fillText(ch, -g.measureText(ch).width / 2, 0);
    g.restore();
    if (ch !== ' ' && r() < drips) {
      const dx = cx + widths[k] * squeeze * (.25 + .5 * r()), len = size * (.2 + .9 * r());
      g.fillStyle = colour; g.globalAlpha = .8;
      g.fillRect(dx, y - size * .05, Math.max(2, size * .045), len);
      g.beginPath(); g.arc(dx + size * .022, y - size * .05 + len, size * .035, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    cx += widths[k] * squeeze;
  });
}

/**
 * The words round the water tower (2048 x 512 px for the full circle, 35.7 m by 5.4 m). The
 * middle of the picture faces the dock. Top line: PEACE AND FREEDOM . WELCOME; under it, larger:
 * HOME OF THE FREE . INDIAN LAND (Commons: Water Tower 2022 3136; Pnw4077).
 */
export function paintTowerWords(seed = 9) {
  const W = 2048, H = 512, r = rng(seed), [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);
  const mid = W / 2;
  brush(g, 'PEACE AND FREEDOM', mid - 390, 165, 58, r, { drips: .1, spacing: .14 });
  brush(g, 'WELCOME', mid + 330, 158, 62, r, { drips: .15, spacing: .14 });
  brush(g, 'HOME OF THE FREE', mid - 420, 320, 96, r, { drips: .35, spacing: .1, maxWidth: 820 });
  brush(g, 'INDIAN LAND', mid + 400, 326, 110, r, { drips: .4, spacing: .1, maxWidth: 640 });
  return c;
}

/** The dock sign panel (1024 x 960 px for 7.4 m x 6.9 m). */
export function paintDockSign(seed = 13) {
  const W = 1024, H = 960, r = rng(seed), [c, g] = canvas(W, H);
  // Whitewashed concrete, grimy at the foot and where the rain runs off the gallery.
  g.fillStyle = '#e4e1d6'; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 260; k++) {
    const x = r() * W, y = r() * H, len = 40 + 300 * r(), a = .03 + .1 * r();
    const gr = g.createLinearGradient(x, y, x, y + len);
    gr.addColorStop(0, `rgba(110,104,92,${a})`); gr.addColorStop(1, 'rgba(110,104,92,0)');
    g.fillStyle = gr; g.fillRect(x, y, 2 + 6 * r(), len);
  }
  const foot = g.createLinearGradient(0, H * .82, 0, H);
  foot.addColorStop(0, 'rgba(90,85,74,0)'); foot.addColorStop(1, 'rgba(90,85,74,.45)');
  g.fillStyle = foot; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(80,75,66,${.05 + .08 * r()})`; g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
  // INDIANS WELCOME, in two lines above the board.
  brush(g, 'INDIANS', W / 2, 108, 92, r, { drips: .3 });
  brush(g, 'WELCOME', W / 2, 205, 92, r, { drips: .35 });
  // The board: white enamel, a black rule, black block capitals.
  const bx = 262, by = 238, bw = 500, bh = 400;
  g.fillStyle = '#2a2a28'; g.fillRect(bx - 10, by - 10, bw + 20, bh + 20);
  g.fillStyle = '#f2efe6'; g.fillRect(bx, by, bw, bh);
  g.strokeStyle = '#1d1d1c'; g.lineWidth = 5; g.strokeRect(bx + 12, by + 12, bw - 24, bh - 24);
  g.fillStyle = '#1b1b1a'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const line = (t, y, size, weight = 800) => {
    g.font = `${weight} ${size}px ${STENCIL}`;
    const wdt = g.measureText(t).width, k = Math.min(1, (bw - 60) / wdt);
    g.save(); g.translate(bx + bw / 2, y); g.scale(k, 1); g.fillText(t, 0, 0); g.restore();
  };
  line('UNITED STATES', by + 78, 58);
  line('PENITENTIARY', by + 140, 58);
  line('ALCATRAZ ISLAND  AREA 12 ACRES', by + 192, 24, 700);
  line('1½ MILES TO TRANSPORT DOCK', by + 226, 24, 700);
  line('ONLY GOVERNMENT BOATS PERMITTED', by + 262, 24, 700);
  line('OTHERS MUST KEEP OFF 200 YARDS', by + 296, 24, 700);
  line('NO ONE ALLOWED ASHORE', by + 334, 26, 800);
  line('WITHOUT A PASS', by + 366, 26, 800);
  g.textAlign = 'left';
  // The red word the occupiers painted over STATES, and rust from the bolts.
  brush(g, 'INDIAN', bx + bw / 2 + 120, by + 70, 46, r, { drips: .2 });
  for (const [x, y] of [[bx + 20, by + 20], [bx + bw - 20, by + 20], [bx + 20, by + bh - 20], [bx + bw - 20, by + bh - 20]]) {
    const gr = g.createLinearGradient(x, y, x, y + 70);
    gr.addColorStop(0, 'rgba(120,70,35,.7)'); gr.addColorStop(1, 'rgba(120,70,35,0)');
    g.fillStyle = gr; g.fillRect(x - 3, y, 6, 70);
  }
  // INDIAN LAND, big and running, across the foot of the panel.
  brush(g, 'INDIAN', W * .36, H - 70, 170, r, { drips: .55, maxWidth: 560 });
  brush(g, 'LAND', W * .8, H - 150, 110, r, { drips: .45 });
  return c;
}

/** A soft fog puff for the sprites: a lumpy bright core fading out, with a flat foot. */
export function paintPuff(seed = 17) {
  const N = 256, r = rng(seed), [c, g] = canvas(N, N);
  for (let k = 0; k < 26; k++) {
    const x = N * (.2 + .6 * r()), y = N * (.38 + .3 * r()), rad = N * (.12 + .2 * r());
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, N, N);
  }
  return c;
}
