// The lamps and signals wear the blue of the photos (53,103,135 on a lit post of 2019; 143,175,206 on the upper half of a signal pole).
// The small things of the street as plain numbers: litter bin, bench, lamps, signal pole, arm and head, lane post, fire hydrant,
// and for the plaza at the Ferry Building: market tent, planter, handrail, streetcar shelter, cafe table, granite bollard.
// Shaped after street photos of The Embarcadero, a few dozen triangles each; things.js draws the slats, mesh and glass in
// the shader. No three.js here, so it is tested in node. Local axes: +x is the way it looks or reaches, +y is up.

/** What the shader paints on a face. */
export const SKIN = Object.freeze({ metal: 0, slats: 1, mesh: 2, globe: 3, signal: 4, stake: 5, dark: 6, cloth: 7, goods: 8, leaf: 9 });
const TEAL = [.036, .132, .200], SKY = [.20, .33, .45], GALVANIZED = [.17, .18, .185], GREEN = [.010, .030, .021], IRON = [.012, .013, .013], WHITE = [.62, .62, .60], RAIL = [.045, .105, .125], STEEL = [.22, .24, .25], FROST = [.50, .58, .53], STONE = [.36, .34, .30], GRANITE = [.31, .30, .28];

function maker() {
  const position = [], normal = [], color = [], skin = [], index = [];
  const corner = (p, n, c, kind, u = 0, v = 0) => { position.push(...p); normal.push(...n); color.push(...c); skin.push(kind, u, v); return position.length / 3 - 1; };
  const k = {
    position, normal, color, skin, index,
    /** Rings of [height, radius, color?] around an upright axis at (x, z). */
    turned(rings, sides, c, kind = SKIN.metal, x = 0, z = 0) {
      for (let r = 0; r + 1 < rings.length; r++) {
        const [y0, r0, c0 = c] = rings[r], [y1, r1] = rings[r + 1], l = Math.hypot(y1 - y0, r0 - r1) || 1, up = (r0 - r1) / l, out = (y1 - y0) / l, first = position.length / 3;
        for (let i = 0; i <= sides; i++) { const a = i / sides * Math.PI * 2, s = Math.sin(a), q = Math.cos(a); corner([x + q * r0, y0, z + s * r0], [q * out, up, s * out], c0, kind, i / sides, y0); corner([x + q * r1, y1, z + s * r1], [q * out, up, s * out], c0, kind, i / sides, y1); }
        for (let i = 0; i < sides; i++) { const a = first + i * 2; if (r0 > 0) index.push(a, a + 1, a + 2); if (r1 > 0) index.push(a + 1, a + 3, a + 2); }
      }
    },
    /** A tube through points [x, y, z, radius] that lie in one upright plane along x. upright: rings stand straight (for a shape that is stretched along x). */
    tube(points, sides, c, kind = SKIN.metal, upright = false) {
      const first = position.length / 3;
      points.forEach(([x, y, z, r], i) => {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, side = upright ? [0, 1] : [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        for (let j = 0; j <= sides; j++) { const t = j / sides * Math.PI * 2, q = Math.cos(t), s = Math.sin(t); corner([x + side[0] * q * r, y + side[1] * q * r, z + s * r], [side[0] * q, side[1] * q, s], c, kind, j / sides, i); }
      });
      for (let i = 0; i + 1 < points.length; i++) for (let j = 0; j < sides; j++) { const a = first + i * (sides + 1) + j, b = a + sides + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
    },
    /** A short round nozzle that points along (dx, dz), with a flat end. rings: [distance from the middle, radius]. */
    nozzle([dx, dz], y, rings, sides, c, kind = SKIN.metal) {
      const first = position.length / 3;
      for (const [far, r] of rings) for (let i = 0; i <= sides; i++) { const a = i / sides * Math.PI * 2, q = Math.cos(a), s = Math.sin(a); corner([dx * far + dz * q * r, y + s * r, dz * far - dx * q * r], [dz * q, s, -dx * q], c, kind, i / sides, y); }
      for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < sides; i++) { const a = first + r * (sides + 1) + i, b = a + sides + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      const [far, r] = rings.at(-1), end = position.length / 3;
      for (let i = 0; i < sides; i++) { const a = i / sides * Math.PI * 2; corner([dx * far + dz * Math.cos(a) * r, y + Math.sin(a) * r, dz * far - dx * Math.cos(a) * r], [dx, 0, dz], c, kind); }
      for (let i = 1; i + 1 < sides; i++) index.push(end, end + i, end + i + 1);
    },
    /** A smooth ball of radius r, its middle at height y. The cap at its foot, in the ground, is left out. */
    ball(y, r, sides, rings, c, kind = SKIN.metal) {
      const first = position.length / 3;
      for (let i = 1; i <= rings; i++) {
        const lean = (i / rings - .5) * Math.PI, up = Math.sin(lean), out = Math.cos(lean);
        for (let j = 0; j <= sides; j++) { const a = j / sides * Math.PI * 2, n = [Math.cos(a) * out, up, Math.sin(a) * out]; corner([n[0] * r, y + up * r, n[2] * r], n, c, kind, j / sides, i / rings); }
      }
      for (let i = 0; i + 1 < rings; i++) for (let j = 0; j < sides; j++) { const a = first + i * (sides + 1) + j, b = a + sides + 1; index.push(a, b, a + 1); if (i + 2 < rings) index.push(b, b + 1, a + 1); }
    },
    /** A flat face through four corners, with (u, v) from (0, 0) to (1, 1). */
    face(a, b, c4, d, c, kind = SKIN.metal) {
      const e = [0, 1, 2].map((i) => b[i] - a[i]), f = [0, 1, 2].map((i) => d[i] - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
      const i = [a, b, c4, d].map((p, j) => corner(p, n.map((v) => v / l), c, kind, j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0)); index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    },
    box([x0, y0, z0], [x1, y1, z1], c, kind = SKIN.metal, front = kind) {
      k.face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c, front); k.face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c, kind);
      k.face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c, kind); k.face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c, kind);
      k.face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c, kind); k.face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c, kind);
    },
  };
  return k;
}
/** A round shrub: a dark core and tufts of leaves around it, each a pair of narrow leaves that points out and up, lit as one ball. */
function tufts(k, leaf, { foot, core, reach, rise, long, wide, many }) {
  const shade = (t) => leaf.map((v) => v * t), hue = (i, n) => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); }, at = foot + .07;
  k.turned([[foot, core, shade(.18)], [foot + rise * .6, core * 1.4, shade(.3)], [foot + rise * 1.12, core * 1.07, shade(.4)], [foot + rise * 1.45, 0]], 7, shade(.4), SKIN.leaf);
  for (let i = 0; i < many; i++) {
    const up = .05 + .95 * (i + .5) / many, a = i * 2.39996, q = Math.sqrt(1 - up * up), n = [q * Math.cos(a), up, q * Math.sin(a)], side = [-Math.sin(a), 0, Math.cos(a)], from = [n[0] * reach, at + up * rise, n[2] * reach], far = long * (1 + .67 * hue(i, 1)), lean = hue(i, 2) - .5, tone = shade(.55 + .5 * up + .5 * hue(i, 3));
    const tip = from.map((v, d) => v + (n[d] + side[d] * lean * .9) * far + (d === 1 ? wide : 0)), first = k.position.length / 3;
    for (const [t, w, dark] of [[0, wide, .45], [0, -wide, .45], [.55, -wide * .85, .9], [1, 0, 1.35], [.55, wide * .85, .9]]) { k.position.push(...from.map((v, d) => v + (tip[d] - v) * t + side[d] * w)); k.normal.push(...n); k.color.push(...tone.map((v) => v * dark)); k.skin.push(SKIN.leaf, t, i); }
    k.index.push(first, first + 1, first + 2, first, first + 2, first + 4, first + 4, first + 2, first + 3);
  }
}
const base = (k, c) => k.turned([[0, .23], [.12, .23], [.2, .17], [.72, .14], [.8, .1]], 8, c);

export const SHAPES = Object.freeze({
  bin(k) {
    k.turned([[0, .31], [.1, .31], [.13, .285]], 10, GREEN); k.turned([[.13, .285], [.74, .30]], 10, GREEN, SKIN.mesh); k.turned([[.74, .325], [.79, .325], [.79, .0]], 10, GREEN);
    k.turned([[.79, .16], [.98, .16]], 6, IRON, SKIN.dark); for (const [x, z] of [[.27, 0], [-.27, 0], [0, .27], [0, -.27]]) k.turned([[.79, .018], [.98, .018]], 4, GREEN, SKIN.metal, x, z);
    k.turned([[.98, .335], [1.03, .335], [1.17, .07], [1.2, .04], [1.24, 0]], 10, GREEN);
  },
  bench(k) {
    const seat = [[.27, .44], [.22, .46], [-.2, .42], [-.25, .47], [-.36, .85]];
    for (let i = 0; i + 1 < seat.length; i++) { const [a, b] = [seat[i], seat[i + 1]]; const n = k.position.length / 3; k.face([a[0], a[1], .93], [a[0], a[1], -.93], [b[0], b[1], -.93], [b[0], b[1], .93], [.022, .058, .040], SKIN.slats); for (let j = 0; j < 4; j++) { k.skin[(n + j) * 3 + 2] = (j > 1 ? i + 1 : i) * 2; } }
    for (const z of [-.86, .86]) { k.tube([[.3, 0, z, .022], [.24, .3, z, .022], [.24, .64, z, .022], [-.28, .66, z, .022]], 4, IRON); k.tube([[-.38, 0, z, .022], [-.24, .42, z, .022], [-.37, .87, z, .02]], 4, IRON); k.tube([[.25, .4, z, .022], [-.24, .38, z, .022]], 4, IRON); }
  },
  /** The double lamp of The Embarcadero: two acorn globes on a teal post. */
  lamp(k) {
    base(k, TEAL); k.turned([[.8, .1], [.9, .075], [5.2, .055], [5.25, .09], [5.32, .09], [5.38, .05], [5.95, .035], [6.0, .06], [6.1, 0]], 7, TEAL);
    for (const x of [-.44, .44]) { k.tube([[0, 5.05, 0, .03], [x * .55, 5.0, 0, .028], [x * .98, 5.12, 0, .028], [x, 5.3, 0, .028]], 5, TEAL); k.turned([[5.28, .05], [5.34, .12], [5.4, .12]], 7, TEAL, SKIN.metal, x); k.turned([[5.4, .11], [5.55, .175], [5.72, .165], [5.86, .10]], 7, WHITE, SKIN.globe, x); k.turned([[5.85, .115], [5.93, .05], [6.02, 0]], 7, TEAL, SKIN.metal, x); }
  },
  /** The plain street lamp of the other streets, one flat head on an arm. */
  streetlamp(k) {
    k.turned([[0, .2], [.04, .2], [.05, .09], [6.3, .055], [6.36, 0]], 7, GALVANIZED); k.tube([[0, 6.05, 0, .035], [.6, 6.24, 0, .03], [1.15, 6.3, 0, .03]], 5, GALVANIZED); k.box([1.05, 6.22, -.13], [1.62, 6.33, .13], GALVANIZED);
  },
  post(k) { k.turned([[0, .2], [.3, .17], [.36, .06], [4.65, .055], [4.7, 0]], 7, TEAL); k.box([.06, 2.5, -.17], [.28, 2.86, .17], IRON, SKIN.dark); },
  /** Pole and curved arm; the arm is one meter long here and gets its length from the place. */
  mast(k) { base(k, TEAL); k.turned([[.8, .12], [2.95, .112]], 8, TEAL); k.turned([[2.95, .112], [5.35, .1], [5.4, .13], [5.55, .13], [5.62, 0]], 8, SKY); k.box([.1, 2.5, -.17], [.32, 2.86, .17], IRON, SKIN.dark); },
  arm(k) { k.tube([[0, 4.75, 0, .085], [.12, 5.0, 0, .08], [.3, 5.22, 0, .072], [.55, 5.4, 0, .062], [.8, 5.48, 0, .054], [1, 5.5, 0, .048]], 6, SKY, SKIN.metal, true); },
  head(k) {
    k.box([-.1, -.52, -.17], [.1, .52, .17], IRON, SKIN.dark, SKIN.signal); k.face([-.02, -.62, .27], [-.02, -.62, -.27], [-.02, .62, -.27], [-.02, .62, .27], IRON, SKIN.dark);
    for (const y of [.345, 0, -.345]) { // a hood over each light
      const first = k.position.length / 3, n = 6;
      for (let i = 0; i <= n; i++) { const a = -.25 + i / n * (Math.PI + .5), s = Math.sin(a), q = Math.cos(a); for (const x of [.1, .3 - .08 * (1 - s)]) { k.position.push(x, y + s * .152, q * .152); k.normal.push(0, s, q); k.color.push(...IRON); k.skin.push(SKIN.dark, 0, 0); } }
      for (let i = 0; i < n; i++) { const a = first + i * 2; k.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  },
  /** The white fire hydrant of San Francisco, its large nozzle toward the road. */
  hydrant(k) {
    k.turned([[0, .19], [.035, .19], [.05, .125], [.44, .12], [.45, .17], [.495, .17], [.5, .125], [.6, .11], [.68, .07], [.71, .035], [.755, .035], [.76, 0]], 9, WHITE);
    k.nozzle([1, 0], .33, [[.08, .075], [.185, .075], [.195, .09], [.235, .09]], 8, WHITE); for (const z of [-1, 1]) k.nozzle([0, z], .37, [[.08, .045], [.165, .045], [.175, .06], [.205, .06]], 6, WHITE);
  },
  stake(k) { k.turned([[0, .14], [.03, .13], [.05, .045]], 7, WHITE, SKIN.stake); k.turned([[.05, .045], [.97, .045], [1, .03], [1.01, 0]], 7, WHITE, SKIN.stake); },
  /** A market tent, 3 by 3 metres, with a cloth table of fruit in front. The color of its roof comes from its place (CLOTH in things.js). */
  tent(k) {
    const one = [1, 1, 1], dim = [.62, .62, .62], w = 1.5, eave = 2.3, low = 2.02, top = [0, 3.12, 0], c = [[w, w], [w, -w], [-w, -w], [-w, w]];
    c.forEach(([x, z], i) => {
      const [x2, z2] = c[(i + 1) % 4], first = k.position.length / 3, n = [(x + x2) / 2, 1.9, (z + z2) / 2], l = Math.hypot(...n);
      for (const p of [[x, eave, z], [x2, eave, z2], top]) { k.position.push(...p); k.normal.push(...n.map((v) => v / l)); k.color.push(...one); k.skin.push(SKIN.cloth, 0, 0); } k.index.push(first, first + 1, first + 2);
      k.face([x, low, z], [x2, low, z2], [x2, eave, z2], [x, eave, z], i % 2 ? dim.map((v) => v * 1.3) : one, SKIN.cloth); k.turned([[0, .035], [eave, .025]], 4, STEEL, SKIN.metal, x * .97, z * .97);
    });
    k.box([.55, 0, -1.3], [1.25, .78, 1.3], [.40, .38, .33], SKIN.metal); k.face([1.22, .80, 1.27], [1.22, .80, -1.27], [.58, .98, -1.27], [.58, .98, 1.27], one, SKIN.goods);
    k.box([-1.2, 0, -1.2], [-.6, .7, .9], [.13, .10, .07], SKIN.dark); k.face([-.6, .71, .9], [-.6, .71, -1.2], [-1.2, .73, -1.2], [-1.2, .73, .9], one, SKIN.goods);
  },
  /** A square concrete planter with a clipped shrub. */
  planter(k) {
    k.box([-.5, 0, -.5], [.5, .56, .5], STONE); k.face([.44, .565, .44], [.44, .565, -.44], [-.44, .565, -.44], [-.44, .565, .44], [.04, .03, .02], SKIN.dark);
    tufts(k, [.085, .130, .040], { foot: .55, core: .30, reach: .34, rise: .42, long: .24, wide: .10, many: 84 });
  },
  /** A wild shrub for a slope, 1.5 metres wide. */
  shrub(k) { tufts(k, [.062, .088, .030], { foot: -.12, core: .42, reach: .46, rise: .56, long: .20, wide: .13, many: 70 }); },
  /** The top of a retaining wall: a pale coping with an iron fence on it, 2 metres along z. */
  parapet(k) {
    k.box([-.10, -.34, -1.01], [.32, .10, 1.01], STONE); for (const y of [.24, .98]) k.box([-.02, y, -1.01], [.02, y + .035, 1.01], IRON);
    for (let i = 0; i < 9; i++) { const z = -.94 + i * .235; k.turned([[.10, .016], [i % 8 ? 1.06 : 1.16, .016]], 3, IRON, SKIN.metal, 0, z); }
  },
  /** The teal handrail of the streetcar platforms: two posts, a rounded top, a bar below. */
  rail(k) {
    // (a tube lies in a plane along x, so the rail runs along x here and is turned at its place)
    k.tube([[-.95, 0, 0, .032], [-.95, .86, 0, .032], [-.86, .97, 0, .032], [.86, .97, 0, .032], [.95, .86, 0, .032], [.95, 0, 0, .032]], 6, RAIL); k.tube([[-.95, .55, 0, .022], [.95, .55, 0, .022]], 5, RAIL);
  },
  /** The streetcar shelter: gray posts, an arched roof of milk glass, a map panel and a bench. It opens toward +x. */
  shelter(k) {
    for (const z of [-1.7, 0, 1.7]) for (const x of [-.55, .55]) if (z || x < 0) k.box([x - .05, 0, z - .05], [x + .05, 2.36, z + .05], STEEL);
    const arch = Array.from({ length: 7 }, (_, i) => { const a = (i / 6 - .5) * 1.75; return [Math.sin(a) * 1.28, 2.05 + Math.cos(a) * .72]; });
    for (let i = 0; i < 6; i++) { const [[x0, y0], [x1, y1]] = [arch[i], arch[i + 1]]; k.face([x0, y0, 2.1], [x1, y1, 2.1], [x1, y1, -2.1], [x0, y0, -2.1], FROST); k.face([x0, y0 - .04, -2.1], [x1, y1 - .04, -2.1], [x1, y1 - .04, 2.1], [x0, y0 - .04, 2.1], FROST.map((v) => v * .75)); }
    for (const z of [-2.1, 2.1]) k.tube(arch.map(([x, y]) => [x, y - .02, z, .035]), 4, STEEL);
    k.box([-.58, .3, -1.6], [-.52, 2.05, -.35], [.06, .13, .15], SKIN.dark, SKIN.metal); k.box([-.5, .42, -.1], [-.1, .47, 1.5], STEEL); k.box([-.58, .3, .1], [-.55, 1.9, 1.6], [.20, .27, .27]);
  },
  /** A round granite bollard of the crossing below the Ferry Building's clock: its size is that of the full game (embarcadero/ferry-lamps.js). */
  bollard(k) { k.ball(.288, .325, 14, 8, GRANITE); },
  /** A cafe table under an umbrella, with two chairs. The color of the umbrella comes from its place. */
  cafe(k) {
    k.turned([[0, .24], [.05, .24], [.06, .03], [2.5, .025]], 6, STEEL); k.turned([[.72, .40], [.75, .40], [.751, 0]], 10, WHITE);
    k.turned([[2.02, 1.32], [2.10, 1.30], [2.56, .06], [2.62, 0]], 8, [1, 1, 1], SKIN.cloth); k.turned([[2.09, 1.29], [2.5, .05]], 8, [.4, .4, .4], SKIN.cloth);
    for (const s of [-1, 1]) { k.box([s * .82 - .2, .42, -.2], [s * .82 + .2, .46, .2], IRON); k.box([s * 1.02 - .02, .46, -.2], [s * 1.02 + .02, .88, .2], IRON); for (const [x, z] of [[-.17, -.17], [.17, -.17], [-.17, .17], [.17, .17]]) k.turned([[0, .016], [.42, .016]], 3, IRON, SKIN.metal, s * .82 + x, z); }
  },
});
export function thing(kind) { const k = maker(); SHAPES[kind](k); return { position: k.position, normal: k.normal, color: k.color, skin: k.skin, index: k.index }; }

/** Where things stand, by kind: { bin: [{ x, y, z, turn, long, lit, s }], ... }. rows: things.json, [kind, x, y, z, turn, extra, meter of the race]. */
export function thingPlaces(rows) {
  const places = Object.fromEntries(Object.keys(SHAPES).map((k) => [k, []]));
  for (const [kind, x, y, z, turn, extra, s] of rows) {
    const at = { x, y, z, turn, long: 1, lit: extra, s };
    if (kind === 'lamp') places[s < 2000 ? 'lamp' : 'streetlamp'].push(at);
    else if (kind === 'mast') { places.mast.push(at); places.arm.push({ ...at, long: extra }); } else places[kind].push(at);
  }
  return places;
}

/** The space that each old thing filled: [radius, from, to] around its foot. */
const SPACE = { bin: [.5, -.2, 1.4], bench: [1.15, -.2, 1.1], lamp: [.6, -.2, 6.8], mast: [.75, -.2, 7], post: [.55, -.2, 5.2], head: [.75, -.95, .95], stake: [.3, -.2, 1.2], hydrant: [.45, -.1, .6] };
/** (x, y, z, class) => is this corner of the packed street part of an old thing that is drawn anew? */
export function thingReplaced(rows) {
  const cells = new Map(), put = (x, z, r, test) => { for (let i = Math.floor((x - r) / 4); i <= Math.floor((x + r) / 4); i++) for (let k = Math.floor((z - r) / 4); k <= Math.floor((z + r) / 4); k++) { const key = i * 100003 + k; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(test); } };
  for (const [kind, x, y, z, turn, long] of rows) {
    const [r, from, to] = SPACE[kind];
    put(x, z, r, (px, py, pz) => py > y + from && py < y + to && (px - x) ** 2 + (pz - z) ** 2 < r * r);
    const reach = kind === 'mast' ? long + .4 : kind === 'lamp' ? 2.4 : 0, q = Math.cos(turn), s = -Math.sin(turn), low = kind === 'mast' ? 4.4 : 5.5;
    for (let t = 1; t < reach + 1; t++) put(x + q * t, z + s * t, 1, (px, py, pz) => { const a = (px - x) * q + (pz - z) * s, b = (pz - z) * q - (px - x) * s; return a > 0 && a < reach && Math.abs(b) < .45 && py > y + low && py < y + 7; });
  }
  return (x, y, z, kind) => /^solid/.test(kind) && (cells.get(Math.floor(x / 4) * 100003 + Math.floor(z / 4))?.some((test) => test(x, y, z)) ?? false);
}
