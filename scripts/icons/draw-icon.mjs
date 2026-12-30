import fs from 'fs';
// Golden Gate tower, front elevation (looking down the roadway), proportions from the real tower:
// ~152 m above deck, legs ~10 m wide at deck stepping in at each strut, ~27 m clear between legs,
// four portals above the road shrinking toward the top, fluted Art Deco struts, saddles on leg tops.
function tower(cx, deckY, H, o = {}) {
  const fill = o.fill || '#C0362C', shade = o.shade || '#8E2219', light = o.light || '#E0583F', flute = o.flute ?? true;
  const gap = 0.185 * H; // clear space between legs
  const W = [0.070, 0.062, 0.055, 0.049, 0.044].map(f => f * H); // leg width per segment, bottom to top
  const open = [0.30, 0.215, 0.155, 0.11]; // portal heights, bottom to top
  const strut = [0.042, 0.040, 0.038, 0.05];
  let y = 0, segs = [], struts = [];
  for (let i = 0; i < 4; i++) { segs.push([y, y + open[i]]); y += open[i]; struts.push([y, y + strut[i]]); y += strut[i]; }
  const capTop = y + 0.035; // leg caps / saddle housings above top strut
  const Y = f => deckY - f * H;
  let s = '';
  // legs: stepped, inner face vertical, outer face steps in at each strut
  for (const side of [-1, 1]) {
    const inner = cx + side * gap / 2;
    for (let i = 0; i < 4; i++) {
      const w = W[i], y0 = Y(segs[i][0]) + (i === 0 ? 2 : 0), y1 = Y(struts[i][1]);
      const x0 = side < 0 ? inner - w : inner;
      s += `<rect x="${x0}" y="${y1}" width="${w}" height="${y0 - y1}" fill="${fill}"/>`;
      // shaded outer half / lit inner sliver for a squared column
      const sx = side < 0 ? x0 : inner + w * 0.55;
      s += `<rect x="${sx}" y="${y1}" width="${w * 0.45}" height="${y0 - y1}" fill="${side < 0 ? light : shade}" opacity="${o.solid ? 0 : 0.55}"/>`;
    }
    // cap / saddle housing
    const w = W[4], x0 = side < 0 ? inner - w : inner;
    s += `<rect x="${x0}" y="${Y(capTop)}" width="${w}" height="${Y(struts[3][1]) - Y(capTop) + 1}" fill="${fill}"/>`;
    s += `<rect x="${x0 + w * 0.18}" y="${Y(capTop + 0.012)}" width="${w * 0.64}" height="${Y(capTop) - Y(capTop + 0.012) + 1}" fill="${fill}"/>`;
  }
  // struts spanning the gap, with Art Deco fluting
  for (let i = 0; i < 4; i++) {
    const y1 = Y(struts[i][1]), y0 = Y(struts[i][0]);
    const x0 = cx - gap / 2, w = gap;
    s += `<rect x="${x0 - 1}" y="${y1}" width="${w + 2}" height="${y0 - y1}" fill="${fill}"/>`;
    // little corbels under each strut
    const c = 0.012 * H;
    s += `<path d="M${x0} ${y0} h${c} L${x0} ${y0 + c} Z M${x0 + w} ${y0} h${-c} L${x0 + w} ${y0 + c} Z" fill="${fill}"/>`;
    if (flute && !o.noflute) {
      const n = 9;
      for (let k = 1; k < n; k++) {
        const fx = x0 + (w * k) / n;
        s += `<rect x="${fx - H * 0.0018}" y="${y1 + (y0 - y1) * 0.18}" width="${H * 0.0036}" height="${(y0 - y1) * 0.64}" fill="${shade}" opacity="0.6"/>`;
      }
    }
  }
  if (o.rim) {
    const rim = o.rim, rw = Math.max(1.5, 0.0055 * H), dark = o.deep || '#7E1F18';
    for (const side of [-1, 1]) {
      const inner = cx + side * gap / 2;
      for (let i = 0; i < 4; i++) {
        const w = W[i], y0 = Y(segs[i][0]), y1 = Y(struts[i][1]);
        const outer = inner + side * w;
        // rim light on the outer edge, toward the sun glow; a darker recessed panel line down the leg face
        s += `<rect x="${side < 0 ? outer : outer - rw}" y="${y1}" width="${rw}" height="${y0 - y1}" fill="${rim}" opacity=".9"/>`;
        s += `<rect x="${inner + side * w * 0.5 - rw * 0.4}" y="${y1 + 4}" width="${rw * 0.8}" height="${y0 - y1 - 8}" fill="${dark}" opacity=".55"/>`;
        // inner face catches sun through the portals
        s += `<rect x="${side < 0 ? inner - rw * 0.8 : inner}" y="${Y(segs[i][1])}" width="${rw * 0.8}" height="${Y(segs[i][0]) - Y(segs[i][1])}" fill="${rim}" opacity=".55"/>`;
        // setback ledge highlight
        s += `<rect x="${side < 0 ? outer : inner}" y="${y1}" width="${w}" height="${rw * 0.7}" fill="${rim}" opacity=".75"/>`;
      }
      const w = W[4], x0 = side < 0 ? inner - w : inner;
      s += `<rect x="${x0 + w * 0.18}" y="${Y(capTop + 0.012)}" width="${w * 0.64}" height="${rw * 0.8}" fill="${rim}"/>`;
      s += `<rect x="${x0}" y="${Y(capTop)}" width="${w}" height="${rw * 0.7}" fill="${rim}" opacity=".8"/>`;
    }
    for (let i = 0; i < 4; i++) {
      const y1 = Y(struts[i][1]), y0 = Y(struts[i][0]);
      s += `<rect x="${cx - gap / 2}" y="${y1}" width="${gap}" height="${rw * 0.8}" fill="${rim}" opacity=".85"/>`;
      s += `<rect x="${cx - gap / 2}" y="${y0 - rw}" width="${gap}" height="${rw}" fill="${dark}" opacity=".6"/>`;
    }
  }
  const saddleL = [cx - gap / 2 - W[4] / 2, Y(capTop + 0.012)], saddleR = [cx + gap / 2 + W[4] / 2, Y(capTop + 0.012)];
  return { svg: s, saddleL, saddleR, Y, gap };
}
const S = 1024;
const defs = `
<linearGradient id="fogFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBF7FB"/><stop offset="1" stop-color="#DCD3E8"/></linearGradient>
<filter id="blur8" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="blur20" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="20"/></filter>
<filter id="blur40" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="40"/></filter>`;
function cables(t, edgeY, stroke, w) {
  const [lx, ly] = t.saddleL, [rx, ry] = t.saddleR;
  return `<path d="M${lx} ${ly} Q ${lx - 110} ${ly + 260} -40 ${edgeY}" stroke="${stroke}" stroke-width="${w}" fill="none" stroke-linecap="round"/>
<path d="M${rx} ${ry} Q ${rx + 110} ${ry + 260} ${S + 40} ${edgeY}" stroke="${stroke}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
}
function suspenders(t, edgeY, deckY, stroke, w, n = 9) {
  let out = '';
  for (const side of [-1, 1]) {
    const [sx, sy] = side < 0 ? t.saddleL : t.saddleR;
    const cx = sx + side * 110, cy = sy + 260, ex = side < 0 ? -40 : S + 40, ey = edgeY;
    for (let i = 1; i <= n; i++) {
      const u = Math.pow(i / (n + 1), 0.85);
      const x = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * ex;
      const y = (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * cy + u * u * ey;
      if (y < deckY - 4) out += `<line x1="${x}" y1="${y}" x2="${x}" y2="${deckY}" stroke="${stroke}" stroke-width="${w}"/>`;
    }
  }
  return out;
}
// paired vertical suspenders, evenly spaced along the span, hanging from the main cable to the deck
function wires(t, edgeY, deckY, stroke, w, spacing, pair) {
  let out = '';
  for (const side of [-1, 1]) {
    const [sx, sy] = side < 0 ? t.saddleL : t.saddleR;
    const cx = sx + side * 110, cy = sy + 260, ex = side < 0 ? -40 : S + 40, ey = edgeY;
    const at = u => [(1 - u) ** 2 * sx + 2 * (1 - u) * u * cx + u * u * ex, (1 - u) ** 2 * sy + 2 * (1 - u) * u * cy + u * u * ey];
    const yAtX = X => { let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; const [x] = at(m); if ((x - X) * side < 0) lo = m; else hi = m; } return at((lo + hi) / 2)[1]; };
    for (let d = spacing * 0.75; ; d += spacing) {
      const X = sx + side * d;
      if (X < -10 || X > S + 10) break;
      const y = yAtX(X);
      if (y >= deckY - 6) break;
      for (const p of [-pair / 2, pair / 2]) out += `<line x1="${X + p}" y1="${y}" x2="${X + p}" y2="${deckY}" stroke="${stroke}" stroke-width="${w}"/>`;
    }
  }
  return out;
}
function rng(seed) { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647; }
// one bank of billows: circles along a baseline + a body below, one gradient over all of it
function bank(y, rMin, rMax, seed, grad, extra = '') {
  const r = rng(seed); let out = `<g fill="url(#${grad})" ${extra}>`;
  for (let x = -80; x < S + 80;) { const rad = rMin + (rMax - rMin) * r(); out += `<circle cx="${x}" cy="${y + rad * 0.55}" r="${rad}"/>`; x += rad * (1.0 + 0.4 * r()); }
  return out + `<rect x="-100" y="${y + rMin * 0.6}" width="${S + 200}" height="${S}"/></g>`;
}
function fogLayers(style) {
  const soft = style === 'real';
  const b = (y, a, z, seed, g, blur) => bank(y, a, z, seed, soft ? g : g + 'B', soft ? `filter="url(#${blur})"` : '');
  let out = '';
  if (soft) out += `<rect x="0" y="690" width="${S}" height="160" fill="url(#hazeF)"/>`;
  out += b(772, 34, 60, 7, 'fogBack', 'blur6');
  out += b(822, 44, 74, 21, 'fogMid', 'blur6');
  out += b(880, 56, 92, 43, 'fogFront', 'blur4');
  if (soft) out += `<g filter="url(#blur12)" opacity=".85"><ellipse cx="430" cy="792" rx="190" ry="14" fill="#FFE9DE"/><ellipse cx="640" cy="806" rx="170" ry="12" fill="#FFF1EA"/><ellipse cx="300" cy="840" rx="160" ry="10" fill="#F7E6F0"/></g>`;
  return out;
}
const fogDefs = `<linearGradient id="fogBackB" gradientUnits="userSpaceOnUse" x1="0" y1="740" x2="0" y2="860"><stop offset="0" stop-color="#FFC09E"/><stop offset=".42" stop-color="#FFC09E"/><stop offset=".42" stop-color="#D99AB3"/><stop offset="1" stop-color="#B88BB8"/></linearGradient>
<linearGradient id="fogMidB" gradientUnits="userSpaceOnUse" x1="0" y1="780" x2="0" y2="920"><stop offset="0" stop-color="#FFE2D0"/><stop offset=".38" stop-color="#FFE2D0"/><stop offset=".38" stop-color="#EBC3D3"/><stop offset="1" stop-color="#C9AED6"/></linearGradient>
<linearGradient id="fogFrontB" gradientUnits="userSpaceOnUse" x1="0" y1="830" x2="0" y2="1024"><stop offset="0" stop-color="#FFFBF7"/><stop offset=".32" stop-color="#FFFBF7"/><stop offset=".32" stop-color="#F1E6F1"/><stop offset="1" stop-color="#DCD0EA"/></linearGradient>
<filter id="blur4" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="blur6" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="5"/></filter>
<filter id="blur12" filterUnits="userSpaceOnUse" x="-300" y="-300" width="1624" height="1624"><feGaussianBlur stdDeviation="10"/></filter>
<linearGradient id="hazeF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFC9A8" stop-opacity="0"/><stop offset="1" stop-color="#FFD9C4" stop-opacity=".55"/></linearGradient>
<linearGradient id="fogBack" gradientUnits="userSpaceOnUse" x1="0" y1="740" x2="0" y2="860"><stop offset="0" stop-color="#FFC7A6"/><stop offset=".5" stop-color="#E8B2BC"/><stop offset="1" stop-color="#A98DB8"/></linearGradient>
<linearGradient id="fogBackHi" gradientUnits="userSpaceOnUse" x1="0" y1="740" x2="0" y2="860"><stop offset="0" stop-color="#F3B9A9"/><stop offset="1" stop-color="#9F86B3"/></linearGradient>
<linearGradient id="fogMid" gradientUnits="userSpaceOnUse" x1="0" y1="780" x2="0" y2="920"><stop offset="0" stop-color="#FFE3D2"/><stop offset=".45" stop-color="#F1CFD6"/><stop offset="1" stop-color="#B7A2CC"/></linearGradient>
<linearGradient id="fogFront" gradientUnits="userSpaceOnUse" x1="0" y1="830" x2="0" y2="1024"><stop offset="0" stop-color="#FFF7F1"/><stop offset=".4" stop-color="#F4E8F1"/><stop offset="1" stop-color="#CFC3E0"/></linearGradient>`;
function fogBank(y, opacity = 1) {
  return `<g opacity="${opacity}">
<rect x="0" y="${y + 60}" width="${S}" height="${S}" fill="url(#fogFill)"/>
<g filter="url(#blur20)"><rect x="-60" y="${y + 30}" width="${S + 120}" height="80" fill="#FBF7FB"/><ellipse cx="150" cy="${y + 35}" rx="260" ry="55" fill="#FBF6FA"/>
<ellipse cx="540" cy="${y + 20}" rx="300" ry="50" fill="#FFFFFF"/>
<ellipse cx="900" cy="${y + 40}" rx="260" ry="60" fill="#F6EFF6"/></g>
<g filter="url(#blur8)" opacity=".7"><ellipse cx="330" cy="${y + 70}" rx="220" ry="22" fill="#E6DCEC"/><ellipse cx="760" cy="${y + 95}" rx="240" ry="20" fill="#E6DCEC"/></g></g>`;
}
const wrap = (body, extraDefs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}"><defs>${defs}${extraDefs}</defs>${body}</svg>`;
const out = {};

// A — Sun disc: dark tower silhouette standing in a huge setting sun, fog swallowing the deck
{
  const t = tower(512, 800, 700, { fill: '#2A1630', shade: '#1a0d20', light: '#2A1630', solid: true, noflute: true });
  out.A = wrap(`
<rect width="${S}" height="${S}" fill="url(#skyA)"/>
<circle cx="512" cy="560" r="330" fill="url(#sunA)"/>
<circle cx="512" cy="560" r="400" fill="#FFB25A" opacity="0.18" filter="url(#blur40)"/>
${cables(t, 860, '#2A1630', 16)}
${t.svg}
${fogBank(790)}
`, `<linearGradient id="skyA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E1B4B"/><stop offset=".45" stop-color="#7A2E5C"/><stop offset=".75" stop-color="#E2604A"/><stop offset="1" stop-color="#F7A55E"/></linearGradient>
<linearGradient id="sunA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE3A3"/><stop offset=".6" stop-color="#FFB25E"/><stop offset="1" stop-color="#FF7E45"/></linearGradient>`);
}
// B — Orange tower at golden hour: lit International Orange tower, sun flare behind, fog sea
{
  const t = tower(512, 800, 700, {});
  out.B = wrap(`
<rect width="${S}" height="${S}" fill="url(#skyB)"/>
<circle cx="512" cy="700" r="260" fill="#FFD08A" opacity=".55" filter="url(#blur40)"/>
<circle cx="512" cy="700" r="120" fill="#FFF1CF" filter="url(#blur20)"/>
${cables(t, 860, '#B3322A', 13)}
${t.svg}
${fogBank(800)}
`, `<linearGradient id="skyB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14183A"/><stop offset=".5" stop-color="#3B2A5E"/><stop offset=".78" stop-color="#C9566A"/><stop offset="1" stop-color="#F3A06A"/></linearGradient>`);
}
// C — Badge: retro striped sunset disc on deep navy, orange tower rising out of it, fog stripes
{
  for (const [key, o_susp, fl] of [['C', true, true], ['C_small', false, false]]) {
  const t = tower(512, 790, 600, { fill: '#C0362C', shade: '#8A2219', solid: true, noflute: !fl });
  const clip = `<clipPath id="disc"><circle cx="512" cy="560" r="330"/></clipPath>`;
  let stripes = '';
  [[650, 18], [700, 24], [752, 30], [806, 38]].forEach(([y, h]) => stripes += `<rect x="0" y="${y}" width="${S}" height="${h}" fill="#15183A"/>`);
  out[key] = wrap(`
<rect width="${S}" height="${S}" fill="#15183A"/>
<g clip-path="url(#disc)"><rect width="${S}" height="${S}" fill="url(#sunC)"/>${stripes}${cables(t, 900, '#15183A', 14)}${o_susp ? wires(t, 900, 784, '#15183A', 3.5, 44, 9) : ''}</g>
<g clip-path="url(#disc)"><rect x="0" y="774" width="${S}" height="16" fill="#C0362C"/><rect x="0" y="774" width="${S}" height="4" fill="#E0583F"/></g>
${t.svg}
<rect x="0" y="790" width="${S}" height="${S}" fill="#15183A"/>
<g clip-path="url(#disc)"><rect x="0" y="790" width="${S}" height="100" fill="url(#fogC)"/></g>
`, clip + `<linearGradient id="sunC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD36E"/><stop offset=".5" stop-color="#FF8A4C"/><stop offset="1" stop-color="#E5486A"/></linearGradient>
<linearGradient id="fogC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6EEF4"/><stop offset="1" stop-color="#F6EEF4" stop-opacity="0"/></linearGradient>`);
}}
// D — Above the fog: tower top only, big and close, rising out of a fog sea at sunset
{
  const t = tower(512, 1180, 1050, {});
  out.D = wrap(`
<rect width="${S}" height="${S}" fill="url(#skyD)"/>
<ellipse cx="512" cy="640" rx="520" ry="160" fill="#FFB86B" opacity=".55" filter="url(#blur40)"/>
${cables(t, 760, '#A92E25', 16)}
${wires(t, 760, 900, '#B8392C', 3.5, 50, 9)}
${t.svg}
<g filter="url(#blur20)"><ellipse cx="200" cy="700" rx="320" ry="70" fill="#FCEFE8"/><ellipse cx="820" cy="690" rx="330" ry="75" fill="#FCEFE8"/></g>
<rect x="0" y="760" width="${S}" height="400" fill="url(#fogD)"/><rect x="-60" y="725" width="${S + 120}" height="70" fill="#FFF4EC" filter="url(#blur20)"/>
<g filter="url(#blur8)"><ellipse cx="512" cy="735" rx="560" ry="30" fill="#FFF7F0"/></g>
`, `<linearGradient id="skyD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#191C45"/><stop offset=".55" stop-color="#6A3364"/><stop offset=".85" stop-color="#F0825A"/><stop offset="1" stop-color="#FFC27A"/></linearGradient>
<linearGradient id="fogD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4EC"/><stop offset="1" stop-color="#E8DCEC"/></linearGradient>`);
}
// E — C's striped sun + tower + wires on D's dusk sky, setting into a fog bank
for (const [key, detail, fog] of [['E_real', true, 'real'], ['E_bold', true, 'bold'], ['E_small_real', false, 'real'], ['E_small_bold', false, 'bold']]) {
  const t = tower(512, 790, 620, detail ? { fill: '#B4321F', shade: '#7A1D16', light: '#C9442E', rim: '#FFC07A', deep: '#6E1A14' } : { fill: '#C0362C', shade: '#8A2219', solid: true, noflute: true });
  let holes = '';
  [[650, 16], [698, 22], [748, 28]].forEach(([y, h]) => holes += `<rect x="0" y="${y}" width="${S}" height="${h}" fill="#3A2150"/>`);
  const ink = '#24163A';
  out[key] = wrap(`
<rect width="${S}" height="${S}" fill="url(#skyE)"/>
<ellipse cx="512" cy="760" rx="560" ry="200" fill="#FF9E62" opacity=".45" filter="url(#blur40)"/>
<circle cx="512" cy="560" r="420" fill="#FF9A55" opacity=".28" filter="url(#blur40)"/><circle cx="512" cy="560" r="330" fill="#FFB463" opacity=".35" filter="url(#blur20)"/><circle cx="512" cy="560" r="300" fill="url(#sunE)"/><circle cx="512" cy="560" r="300" fill="url(#sunCore)"/><g clip-path="url(#discE)">${holes}</g>
${detail ? wires(t, 920, 780, ink, 3.5, 44, 9) : ''}
${cables(t, 920, ink, detail ? 14 : 18)}${detail ? `<g transform="translate(0,-4)" opacity=".55">${cables(t, 920, '#FF9F6A', 3)}</g>` : ''}
<rect x="0" y="776" width="${S}" height="16" fill="#C0362C"/><rect x="0" y="776" width="${S}" height="4" fill="#E0583F"/>
${t.svg}
${fogLayers(fog)}
${detail ? `<rect width="${S}" height="${S}" filter="url(#grain)" opacity=".05" style="mix-blend-mode:overlay"/>` : ''}
`, fogDefs + `<clipPath id="discE"><circle cx="512" cy="560" r="300"/></clipPath>
<linearGradient id="skyE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#171A42"/><stop offset=".5" stop-color="#4F2C62"/><stop offset=".8" stop-color="#C85A6A"/><stop offset="1" stop-color="#F5A06A"/></linearGradient>
<linearGradient id="sunE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD36E"/><stop offset=".55" stop-color="#FF8A4C"/><stop offset="1" stop-color="#F0566A"/></linearGradient>
<radialGradient id="sunCore" cx=".5" cy=".38" r=".6"><stop offset="0" stop-color="#FFF6D8" stop-opacity=".75"/><stop offset=".5" stop-color="#FFE0A0" stop-opacity=".15"/><stop offset="1" stop-color="#FFE0A0" stop-opacity="0"/></radialGradient>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .9 0"/></filter>
<linearGradient id="fogE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4EC"/><stop offset="1" stop-color="#E6DAEC"/></linearGradient>`);
}
for (const [k, v] of Object.entries(out)) fs.writeFileSync(`${k}.svg`, v);
