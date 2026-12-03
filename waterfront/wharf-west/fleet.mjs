// The five historic ships of Hyde Street Pier, drawn to their photographs (Wikimedia Commons,
// see the asset pass SOURCES.md) and their published main dimensions.
// Each builder fills a Builder (solid parts) and a segment list (standing rigging).
import {rgb} from '../marina-landmarks/geometry.js';
import {Hull, house, spar, line} from './hull.mjs';
import {BERTHS} from './berths.mjs';

const C = {};
for (const [k, v] of Object.entries({
  black: '#1d1d1f', blackHull: '#232426', red: '#8e2c22', boot: '#a5372a', grey: '#c3c2bb', gold: '#c49a3c',
  deck: '#9a8466', deckDark: '#6f5e49', buff: '#cdbf98', varnish: '#8b6239', spar: '#6e5034', yard: '#a8925f',
  sail: '#e4dcc6', white: '#e9e7de', cream: '#ddd5bd', window: '#2e3538', roofTan: '#c8b48e', tugRed: '#c8452a',
  stack: '#d98a33', iron: '#3a3a38', green: '#2f6b4a', almaDeck: '#7b4c36', rust: '#8a4a2e', boat: '#dedbd0',
  pole: '#56483a', paddle: '#d8d4c8', guard: '#3b3633', teak: '#7a5636',
}))C[k] = rgb(v);
export const COLOURS = C;

function furled(kit, hull, along, y, half, near) {
  // A yard with its sail furled on top, square to the keel.
  spar(kit, hull, [along, y, -half], [along, y, half], near ? .17 : .22, C.yard, near ? 6 : 3);
  if (near) kit.beam(...hull.p(along, y + .12, -half * .9), ...hull.p(along, y + .12, half * .9), .42, .38, C.sail);
}
function shrouds(lines, hull, along, top, deckY, halfBeam, count, spread) {
  for (const side of [-1, 1]) for (let k = 0; k < count; k++) {
    line(lines, hull, [along, top, 0], [along - spread / 2 + (spread * k) / Math.max(1, count - 1), deckY + 1.0, side * halfBeam]);
  }
}

function ratlines(lines, hull, along, top, deckY, halfBeam, count, spread, step = .55) {
  // Horizontal ratlines between neighbouring lower shrouds, as climbed on the real ship.
  const foot = (k, side) => [along - spread / 2 + (spread * k) / Math.max(1, count - 1), deckY + 1.0, side * halfBeam];
  const head = [along, top, 0], out = lines.fine ?? lines;
  for (const side of [-1, 1]) for (let h = deckY + 1.6; h < top - 1.2; h += step) {
    const t = (h - (deckY + 1.0)) / (top - (deckY + 1.0));
    const at = (k) => foot(k, side).map((v, i) => v + (head[i] - v) * t);
    line(out, hull, at(0), at(count - 1));
  }
}
function lifeboat(kit, hull, along, y, across, len, col) {
  // A clinker boat upside-up on chocks: a short lofted hull and a canvas cover.
  for (let k = 0; k < 6; k++) {
    const a0 = -len / 2 + (k * len) / 6, a1 = a0 + len / 6, w = (a) => .7 * Math.pow(Math.max(0, 1 - Math.pow((2 * a) / len, 2)), .5);
    for (const s of [-1, 1]) kit.quadFacing(hull.p(along + a0, y, across + s * w(a0) * .55), hull.p(along + a1, y, across + s * w(a1) * .55),
      hull.p(along + a1, y + .62, across + s * w(a1)), hull.p(along + a0, y + .62, across + s * w(a0)), col, hull.p(0, 0, s * 40).map((v, i) => v - hull.p(0, 0, 0)[i]));
    kit.quadFacing(hull.p(along + a0, y + .62, across - w(a0)), hull.p(along + a1, y + .62, across - w(a1)), hull.p(along + a1, y + .66, across + w(a1)), hull.p(along + a0, y + .66, across + w(a0)), C.sail, [0, 1, 0]);
  }
}
function portholes(kit, hull, from, to, y, across, step, col) {
  // Glass goes on the glow kit (lit from inside at night) when the caller provides one.
  for (let a = from; a <= to; a += step) house(kit.glow ?? kit, hull, a, across, .34, .06, y, .34, col, col);
}

function balclutha(kit, lines, near) {
  const b = BERTHS.find((s) => s.id === 'balclutha');
  const hull = new Hull(b, {
    draft: 4.2, free: 5.0, sheerRise: 1.3, sheerBow: 1.9, bulwark: 1.1, raised: .85, bowRake: 2.2, sternRake: 1.4, bowPow: 2.4,
    bands: [[.38, C.boot], [2.7, C.grey], [4.55, C.blackHull], [4.75, C.gold], [99, C.blackHull]],
    deck: C.deck, rail: C.blackHull, bulwarkInside: C.white,
  });
  hull.build(kit, near);
  const L = b.length / 2, dy = (a) => hull.deckY(a);
  // Poop and forecastle decks, the midship and after deckhouses.
  // Break of the poop and of the forecastle: white bulkheads across the deck.
  for (const u of [-.74, .80]) {
    const half = Math.hypot(...[0, 2].map((k) => hull.at(u, dy(u * L * .97), 1)[k] - hull.at(u, dy(u * L * .97), -1)[k])) / 2;
    house(kit, hull, u * L * .97, 0, .25, 2 * half - .5, dy(u * L * .97), .85, C.white, C.white);
  }
  house(kit, hull, 9, 0, 11, 4.6, dy(9), 2.3, C.white, C.deckDark);
  if (near) {
    house(kit, hull, -10, 0, 6, 3.6, dy(-10), 2.1, C.white, C.deckDark);
    house(kit, hull, -L + 3.2, 0, 1.2, 1.2, dy(-L + 3) + 1.15, 1.0, C.teak, C.teak); // wheel box
    for (const a of [-4, 22]) house(kit, hull, a, 0, 3.2, 3.0, dy(a), .7, C.deckDark, C.teak); // hatches
    for (const s of [-1, 1]) lifeboat(kit, hull, 9, dy(9) + 2.35, s * 1.15, 6.4, C.white);
    for (const s of [-1, 1]) portholes(kit, hull, 4.5, 13.5, dy(9) + 1.2, s * 2.32, 2.2, C.window);
    for (const s of [-1, 1]) house(kit, hull, L - 4.2, s * (b.beam / 2 - .5), 1.6, .5, dy(L - 4) + 1.6, .9, C.black, C.black); // anchors
    // Capstans on the forecastle and the poop, the ship's wheel aft.
    for (const a of [L - 5, -L + 12]) { const p = hull.p(a, dy(a) + 1.15, 0); kit.cylinder(p[0], p[1], p[2], .45, .9, C.teak, 10); }
    const w = hull.p(-L + 4.6, dy(-L + 4.6) + 1.15, 0);
    spar(kit, hull, [-L + 4.6, dy(-L + 4.6) + 2.0, -.7], [-L + 4.6, dy(-L + 4.6) + 2.0, .7], .08, C.teak, 6);
    kit.cylinder(w[0], w[1], w[2], .12, .9, C.teak, 6);
  }
  // Bowsprit and jib-boom, rising 14 degrees from the stem head.
  const stem = [L - .4, hull.deckY(L) + 1.4, 0], tip = [L + 16.5, stem[1] + 4.1, 0];
  spar(kit, hull, stem, tip, near ? .32 : .4, C.buff, near ? 8 : 4);
  if (near) {
    // Figurehead under the bowsprit: a slender white figure with a gilt scroll above.
    spar(kit, hull, [L + .55, stem[1] - .5, 0], [L + .05, stem[1] - 2.3, 0], .17, C.white, 6);
    kit.ball(...hull.p(L + .6, stem[1] - .35, 0), .2, C.white, 1, 0);
    spar(kit, hull, [L - .2, stem[1] - .1, 0], [L + .9, stem[1] + .1, 0], .12, C.gold, 5);
  }
  // Masts: lower masts buff, topmasts and topgallants varnished; trucks above water.
  const masts = [
    {a: 19.5, top: 44.5, yards: [[19, 13.2], [24, 11.9], [27.8, 10.8], [31.5, 8.9], [34.7, 7.7], [37.6, 6.1]]},
    {a: -.5, top: 47.5, yards: [[20, 13.6], [25, 12.3], [29, 11.0], [33, 9.2], [36.3, 7.9], [39.5, 6.3]]},
    {a: -18.5, top: 40.0, yards: [[18.5, 10.6], [23, 9.3], [26.5, 8.2], [29.8, 6.6], [33, 5.0]]},
  ];
  const deckY = dy(0);
  for (const [i, m] of masts.entries()) {
    const lowerTop = m.yards[0][0] + 3.0, topTop = m.yards[3][0] - .6;
    spar(kit, hull, [m.a, dy(m.a), 0], [m.a, lowerTop + 1.2, 0], near ? .44 : .5, C.buff, near ? 10 : 4);
    spar(kit, hull, [m.a - .5, lowerTop - .8, 0], [m.a - .5, topTop + 1, 0], near ? .3 : .34, C.varnish, near ? 8 : 4);
    spar(kit, hull, [m.a - .5, topTop - .6, 0], [m.a - .5, m.top, 0], near ? .18 : .22, C.varnish, near ? 6 : 3);
    if (near) {
      house(kit, hull, m.a - .4, 0, 3.4, 4.6, lowerTop - .1, .32, C.black, C.black); // top
      house(kit, hull, m.a - .5, 0, 1.4, 2.6, topTop, .22, C.black, C.black); // crosstrees
      kit.ball(...hull.p(m.a - .5, m.top + .15, 0), .26, C.white, 1, 0);
    }
    for (const [y, half] of m.yards) furled(kit, hull, m.a, y, half, near);
    // Standing rigging: lower and topmast shrouds, the stays to the next mast forward.
    shrouds(lines, hull, m.a, lowerTop, deckY, b.beam / 2 + .2, near ? 5 : 2, 5);
    if (near) ratlines(lines, hull, m.a, lowerTop, deckY, b.beam / 2 + .2, 5, 5);
    shrouds(lines, hull, m.a - .5, topTop, lowerTop, 2.2, near ? 3 : 1, 2);
    if (near) {
      for (const [y, half] of m.yards) for (const s of [-1, 1]) line(lines, hull, [m.a, y, s * half], [m.a - 9, y - 6, s * (b.beam / 2)]);
      line(lines, hull, [m.a - .5, m.top - .5, 0], [m.a - .5, deckY + 1, b.beam / 2 + .2]);
      line(lines, hull, [m.a - .5, m.top - .5, 0], [m.a - .5, deckY + 1, -b.beam / 2 - .2]);
    }
    const fwd = i === 0 ? null : masts[i - 1];
    for (const [hy, k] of [[lowerTop, .0], [topTop, .3], [m.top - 1, .6]]) {
      line(lines, hull, [m.a, hy, 0], fwd ? [fwd.a, Math.max(dy(fwd.a) + 2, hy - 15), 0] : [tip[0] - (1 - k) * 12, tip[1] - (1 - k) * 3, 0]);
    }
  }
  // Spanker gaff and boom over the poop.
  spar(kit, hull, [-19, dy(-19) + 2.6, 0], [-L - 6, dy(-L) + 3.0, 0], near ? .16 : .2, C.yard, near ? 6 : 3);
  spar(kit, hull, [-19, 26, 0], [-L - 2, 31, 0], near ? .14 : .18, C.yard, near ? 6 : 3);
  if (near) kit.beam(...hull.p(-20, dy(-19) + 2.85, 0), ...hull.p(-L - 4.5, dy(-L) + 3.2, 0), .45, .45, C.sail);
  // Bobstay and martingale under the jib-boom, jib stays to the foremast.
  line(lines, hull, tip, [L - .2, 1.6, 0]);
  for (let k = 0; k < 3; k++) line(lines, hull, [L + 5 + k * 4, stem[1] + 1 + k, 0], [19.5, 27 + k * 3.6, 0]);
  return hull;
}

function thayer(kit, lines, near) {
  const b = BERTHS.find((s) => s.id === 'thayer');
  const hull = new Hull(b, {
    draft: 3.3, free: 2.6, sheerRise: 1.0, sheerBow: 1.7, bulwark: .95, bowRake: 2.0, sternRake: 1.6, bowPow: 2.2, sternPow: 2.6,
    bands: [[.35, C.boot], [2.3, C.blackHull], [2.48, C.gold], [99, C.blackHull]],
    deck: C.deck, rail: C.blackHull, bulwarkInside: C.cream,
  });
  hull.build(kit, near);
  const L = b.length / 2, dy = (a) => hull.deckY(a);
  house(kit, hull, -L + 7, 0, 10, 6.2, dy(-L + 7), 1.9, C.cream, C.teak);
  house(kit, hull, 12.5, 0, 4.5, 3.2, dy(12.5), 1.8, C.cream, C.teak);
  if (near) {
    for (const a of [-3, 5]) house(kit, hull, a, 0, 3, 2.8, dy(a), .6, C.deckDark, C.teak);
    for (const s of [-1, 1]) portholes(kit, hull, -L + 3.5, -L + 10.5, dy(-L + 7) + .9, s * 3.12, 1.75, C.window);
    lifeboat(kit, hull, -L - 1.4, dy(-L) + 1.8, 0, 5.2, C.white);
    for (const s of [-1, 1]) spar(kit, hull, [-L + .6, dy(-L), s * 2.4], [-L - 1.4, dy(-L) + 3.0, s * 2.4], .07, C.black, 4);
  }
  const stem = [L - .3, dy(L) + 1.2, 0], tip = [L + 13.5, stem[1] + 3.4, 0];
  spar(kit, hull, stem, tip, near ? .26 : .32, C.varnish, near ? 8 : 4);
  const masts = [{a: 12.3, top: 33.5}, {a: 1.3, top: 33.8}, {a: -9.8, top: 33.0}];
  for (const [i, m] of masts.entries()) {
    const head = m.top - 7.5;
    spar(kit, hull, [m.a, dy(m.a), 0], [m.a, head + 1, 0], near ? .3 : .36, C.varnish, near ? 8 : 4);
    spar(kit, hull, [m.a - .25, head - 1.2, 0], [m.a - .25, m.top, 0], near ? .16 : .2, C.buff, near ? 6 : 3);
    if (near) house(kit, hull, m.a - .1, 0, .9, 2.6, head, .2, C.black, C.black);
    // Boom (sail furled on it) and gaff aft of each mast.
    const boomEnd = i === 2 ? -L - 6.5 : masts[i + 1].a + 1.2, y0 = dy(m.a) + 1.7;
    spar(kit, hull, [m.a - .3, y0, 0], [boomEnd, y0 + .5, 0], near ? .15 : .19, C.varnish, near ? 6 : 3);
    if (near) kit.beam(...hull.p(m.a - .6, y0 + .25, 0), ...hull.p(boomEnd + 1, y0 + .7, 0), .55, .5, C.sail);
    spar(kit, hull, [m.a - .3, head - 2, 0], [boomEnd + 2, head + 2.2, 0], near ? .12 : .16, C.varnish, near ? 6 : 3);
    shrouds(lines, hull, m.a, head, dy(m.a), b.beam / 2 + .15, near ? 3 : 1, 3);
    if (near) ratlines(lines, hull, m.a, head, dy(m.a), b.beam / 2 + .15, 3, 3, .6);
    const fwd = i === 0 ? tip : [masts[i - 1].a, head - 3, 0];
    line(lines, hull, [m.a, head, 0], fwd);
    line(lines, hull, [m.a - .25, m.top, 0], i === 0 ? [tip[0] - 2, tip[1] - .4, 0] : [masts[i - 1].a - .25, m.top - 1, 0]);
    if (near) line(lines, hull, [m.a - .3, head - 2, 0], [boomEnd + 2, head + 2.2, 0].map((v, k) => (k === 1 ? v + .1 : v)));
  }
  line(lines, hull, tip, [L - .2, 1.2, 0]);
  return hull;
}

function hercules(kit, lines, near) {
  const b = BERTHS.find((s) => s.id === 'hercules');
  const hull = new Hull(b, {
    draft: 3.8, free: 2.1, sheerRise: .7, sheerBow: 2.0, bulwark: .9, bowRake: 1.0, sternRake: .4, bowPow: 1.9, sternPow: 2.4, sternFull: .5,
    bands: [[.25, C.red], [2.0, C.blackHull], [2.18, C.gold], [99, C.blackHull]],
    deck: C.deck, rail: C.blackHull, bulwarkInside: C.tugRed,
  });
  hull.build(kit, near);
  const dy = (a) => hull.deckY(a), d = dy(0);
  // Main deckhouse: red with a white band under the boat deck, then the round pilothouse.
  house(kit, hull, -1, 0, 19, 5.4, d, 2.35, C.tugRed, C.white);
  house(kit, hull, -1, 0, 19.4, 5.8, d + 2.35, .14, C.white, C.white);
  house(kit, hull, 1.5, 0, 8, 4.2, d + 2.5, 1.9, C.tugRed, C.white);
  const ph = hull.p(5.8, d + 2.5, 0);
  kit.cylinder(ph[0], ph[1], ph[2], 1.75, 2.0, C.tugRed, near ? 18 : 8);
  kit.cylinder(ph[0], ph[1] + 2.0, ph[2], 1.8, .14, C.white, near ? 18 : 8);
  (near ? kit.glow ?? kit : kit).cylinder(ph[0], ph[1] + 2.14, ph[2], 1.72, 1.15, near ? C.window : C.white, near ? 18 : 8);
  kit.cylinder(ph[0], ph[1] + 3.29, ph[2], 1.95, .22, C.white, near ? 18 : 8);
  if (near) for (let k = 0; k < 12; k++) {
    const t = (k / 12) * Math.PI * 2, r = 1.74;
    kit.rod([ph[0] + Math.cos(t) * r, ph[1] + 2.14, ph[2] + Math.sin(t) * r], [ph[0] + Math.cos(t) * r, ph[1] + 3.29, ph[2] + Math.sin(t) * r], .05, C.white, 3);
  }
  // Tall stack (buff-orange, black top) and the two pole masts.
  const st = hull.p(-.8, d + 4.4, 0);
  kit.cylinder(st[0], st[1], st[2], .95, 6.6, C.stack, near ? 16 : 8);
  kit.cylinder(st[0], st[1] + 6.6, st[2], .98, 1.4, C.black, near ? 16 : 8);
  spar(kit, hull, [9.5, dy(9.5), 0], [9.5, 15.5, 0], .14, C.pole, near ? 6 : 3);
  spar(kit, hull, [-7, d + 4.4, 0], [-7, 13.5, 0], .12, C.pole, near ? 6 : 3);
  if (near) {
    // Lifeboats on the boat deck, ventilator cowls beside the stack, white rail.
    for (const s of [-1.6, 1.6]) house(kit, hull, -6.2, s, 4.6, 1.3, d + 2.5, .7, C.boat, C.boat);
    for (const s of [-1, 1]) portholes(kit, hull, -9.5, 7.5, d + 1.25, s * 2.73, 1.7, C.window);
    for (const s of [-1, 1]) house(kit, hull, -1, s * 2.75, 18.6, .05, d + 1.9, .1, C.white, C.white);
    for (const s of [-1, 1]) {
      spar(kit, hull, [-3.0, d + 2.5, s * 1.6], [-3.0, d + 5.0, s * 1.6], .16, C.tugRed, 6);
      kit.ball(...hull.p(-3.0, d + 5.1, s * 1.6), .38, C.tugRed, 1, 0);
    }
    for (const s of [-1, 1]) for (let a = -10; a <= 8; a += 2) spar(kit, hull, [a, d + 2.49, s * 2.85], [a, d + 3.4, s * 2.85], .03, C.white, 3);
    for (const s of [-1, 1]) spar(kit, hull, [-10.2, d + 3.4, s * 2.85], [8.2, d + 3.4, s * 2.85], .04, C.white, 3);
    // Big rope fender on the stem and the towing bitts aft.
    spar(kit, hull, [b.length / 2 - .6, dy(b.length / 2) + .8, 0], [b.length / 2 + .2, 1.2, 0], .45, C.teak, 6);
    house(kit, hull, -15, 0, 1, 1.2, dy(-15), .9, C.black, C.black);
  }
  line(lines, hull, [9.5, 15.3, 0], [-7, 13.3, 0]);
  line(lines, hull, [9.5, 15.3, 0], [b.length / 2 - .5, dy(b.length / 2) + 1, 0]);
  line(lines, hull, [-7, 13.3, 0], [-b.length / 2 + 1, dy(-b.length / 2) + 1, 0]);
  for (const s of [-1, 1]) line(lines, hull, [9.5, 15, 0], [9.5, dy(9.5) + 1, s * 3.6]);
  return hull;
}

function eureka(kit, lines, near) {
  const b = BERTHS.find((s) => s.id === 'eureka');
  // Narrow hull under wide guards; double-ended.
  const hull = new Hull(b, {
    draft: 2.4, free: 1.7, sheerRise: .35, bulwark: 0, bowRake: .4, sternRake: .4, bowPow: 2.6, sternPow: 2.6, sternFull: .62,
    bands: [[.3, C.red], [99, C.blackHull]], deck: C.guard, rail: C.blackHull,
  });
  hull.build(kit, near);
  const guards = new Hull(b, {
    length: b.length + 6, beam: b.guards, draft: .01, free: 2.35, sheerRise: .2, bulwark: 0, bowRake: 0, sternRake: 0,
    bowPow: 2.7, sternPow: 2.7, sternFull: .62, flare: 0,
    bands: [[2.05, C.guard], [99, C.white]], deck: C.deck, rail: C.white,
  });
  // Only the guard rim (y 1.7..2.35) of the second hull is wanted.
  guards.form.base = 1.7;
  guards.build(kit, near);
  const ring = (len, beam, y0, h, wall, roof, n, target = kit) => {
    const g = new Hull(b, {length: len, beam, base: y0, draft: 1, free: y0 + h, sheerRise: 0, bulwark: 0, bowRake: 0, sternRake: 0,
      bowPow: 2.7, sternPow: 2.7, sternFull: .62, flare: 0, bands: [[99, wall]], deck: roof, rail: roof});
    g.build(target, n);
    return g;
  };
  // Main-deck cabin, its window band, the upper saloon cabin and the hurricane roof.
  ring(b.length - 4, b.guards - 2.4, 2.35, 3.0, C.white, C.white, near);
  ring(b.length - 3.4, b.guards - 2.3, 3.55, 1.0, near ? C.window : C.white, C.white, near, near ? kit.glow ?? kit : kit);
  ring(b.length - 12, b.guards - 4.6, 5.35, 2.6, C.white, C.roofTan, near);
  ring(b.length - 11.6, b.guards - 4.5, 6.1, .95, near ? C.window : C.white, C.roofTan, near, near ? kit.glow ?? kit : kit);
  ring(b.length - 11, b.guards - 4.0, 7.95, .1, C.white, C.roofTan, near);
  const roof = 8.05, L = b.length / 2;
  if (near) for (const [len, beam, y0, h] of [[b.length - 3.4, b.guards - 2.3, 3.55, 1.0], [b.length - 11.6, b.guards - 4.5, 6.1, .95]]) {
    // White window posts round both window bands so they read as rows of sash windows.
    const g = new Hull(b, {length: len, beam: beam + .06, base: y0, draft: 1, free: y0 + h, sheerRise: 0, bulwark: 0, bowRake: 0, sternRake: 0,
      bowPow: 2.7, sternPow: 2.7, sternFull: .62, flare: 0, bands: [[99, C.white]], deck: C.white, rail: C.white});
    for (let u = -.96; u <= .96; u += 1.35 / (len / 2)) for (const side of [-1, 1]) {
      const a = g.at(u, y0, side), c = g.at(u, y0 + h, side);
      kit.rod(a, c, .07, C.white, 3);
    }
  }
  // Pilothouses at both ends with their name boards, the black stack and the walking beam.
  for (const s of [-1, 1]) {
    house(kit, hull, s * (L - 10), 0, 3.6, 4.4, roof, 2.5, C.white, C.white);
    if (near) house(kit.glow ?? kit, hull, s * (L - 10), 0, 3.7, 4.5, roof + 1.2, .8, C.window, C.white);
    house(kit, hull, s * (L - 10), 0, 4.0, 4.8, roof + 2.5, .14, C.white, C.white);
    house(kit, hull, s * (L - 9.6), 0, .35, 3.6, roof + 2.64, .7, C.white, C.white);
    spar(kit, hull, [s * (L - 13.5), roof, 0], [s * (L - 13.5), roof + 9, 0], .1, C.pole, 4);
  }
  const st = hull.p(-3.5, roof, 0);
  kit.cylinder(st[0], st[1], st[2], 1.25, 12.5, C.black, near ? 16 : 8);
  // Gallows frame (A-frame) and the diamond walking beam above the engine.
  for (const s of [-1, 1]) {
    spar(kit, hull, [3.4, roof, s * 2.6], [4.4, roof + 6.8, s * .25], .28, C.black, near ? 6 : 3);
    spar(kit, hull, [5.4, roof, s * 2.6], [4.4, roof + 6.8, s * .25], .28, C.black, near ? 6 : 3);
  }
  for (const [a, c] of [[[-1.5, roof + 6.9], [4.4, roof + 8.4]], [[4.4, roof + 8.4], [10.3, roof + 6.9]], [[10.3, roof + 6.9], [4.4, roof + 5.4]], [[4.4, roof + 5.4], [-1.5, roof + 6.9]]]) {
    spar(kit, hull, [a[0], a[1], 0], [c[0], c[1], 0], .2, C.black, near ? 6 : 3);
  }
  // Paddle boxes: half discs on each side amidships, white with radiating slats.
  for (const s of [-1, 1]) {
    const R = 5.2, cx = 1.5, y0 = 1.9, w = b.guards / 2 - .05;
    const pts = [];
    for (let k = 0; k <= (near ? 16 : 6); k++) {
      const t = Math.PI * k / (near ? 16 : 6);
      pts.push([cx + Math.cos(t) * R, y0 + Math.sin(t) * R]);
    }
    for (let k = 0; k < pts.length - 1; k++) {
      kit.quadFacing(hull.p(pts[k][0], y0, s * w), hull.p(pts[k + 1][0], y0, s * w), hull.p(pts[k + 1][0], pts[k + 1][1], s * w), hull.p(pts[k][0], pts[k][1], s * w), C.paddle, hull.p(0, 0, s * 50).map((v, i) => v - hull.p(0, 0, 0)[i]));
      if (near) spar(kit, hull, [cx, y0 + .3, s * (w + .06)], [pts[k][0], pts[k][1], s * (w + .06)], .07, C.iron, 3);
    }
    if (near) spar(kit, hull, [cx - R, y0 + .02, s * (w + .06)], [cx + R, y0 + .02, s * (w + .06)], .1, C.iron, 3);
  }
  for (const s of [-1, 1]) line(lines, hull, [s * (L - 13.5), roof + 8.8, 0], [s * (L - 2), roof, 0]);
  line(lines, hull, [L - 13.5, roof + 8.8, 0], [-L + 13.5, roof + 8.8, 0]);
  for (const s of [-1, 1]) line(lines, hull, [-3.5, roof + 12, 0], [-3.5, roof, s * 4.5]);
  return hull;
}

function alma(kit, lines, near) {
  const b = BERTHS.find((s) => s.id === 'alma');
  const hull = new Hull(b, {
    ends: 'square', draft: 1.0, free: 1.15, sheerRise: .35, bulwark: .45, bowRake: 1.4, sternRake: .9, flare: .06,
    bands: [[.12, C.red], [.82, C.white], [.92, C.green], [1.02, C.white], [1.12, C.red], [99, C.white]],
    deck: C.almaDeck, rail: C.white, bulwarkInside: C.white,
  });
  hull.build(kit, near);
  const L = b.length / 2, dy = (a) => hull.deckY(a);
  house(kit, hull, -L + 3.4, 0, 4.2, 3.6, dy(-L + 3.4), 1.25, C.white, C.teak);
  house(kit, hull, 1, 0, 4.4, 3.2, dy(1), .55, C.rust, C.rust);
  const stem = [L - .2, dy(L) + .9, 0], tip = [L + 6.5, stem[1] + 1.4, 0];
  spar(kit, hull, stem, tip, .16, C.spar, near ? 6 : 3);
  const masts = [{a: 4.2, top: 20.5}, {a: -2.6, top: 19.0}];
  for (const [i, m] of masts.entries()) {
    spar(kit, hull, [m.a, dy(m.a), 0], [m.a, m.top, 0], near ? .19 : .24, C.spar, near ? 8 : 3);
    const boomEnd = i === 0 ? -1.6 : -L - 4.5, y0 = dy(m.a) + 1.4;
    spar(kit, hull, [m.a - .2, y0, 0], [boomEnd, y0 + .4, 0], .11, C.spar, near ? 6 : 3);
    if (near) kit.beam(...hull.p(m.a - .4, y0 + .2, 0), ...hull.p(boomEnd + .6, y0 + .55, 0), .45, .42, C.cream);
    spar(kit, hull, [m.a - .2, m.top - 6.5, 0], [boomEnd + 1.5, m.top - 3.5, 0], .09, C.spar, near ? 6 : 3);
    shrouds(lines, hull, m.a, m.top - 6, dy(m.a), b.beam / 2 + .1, near ? 2 : 1, 1.5);
    line(lines, hull, [m.a, m.top - .5, 0], i === 0 ? tip : [masts[0].a, m.top - 4, 0]);
  }
  line(lines, hull, tip, [L - .1, .6, 0]);
  return hull;
}

export const SHIPS = Object.freeze({balclutha, thayer, hercules, eureka, alma});
