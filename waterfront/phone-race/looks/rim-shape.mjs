// The rim of a rival's wheel as plain numbers: five pairs of spokes, a lip, a dark bowl behind them and a hub, 390 triangles.
// The street fleet's rims were made small by a machine: next to the player's car their spokes looked like splinters.
// No three.js here, so it is tested in node.
const TURN = 2 * Math.PI, ROUND = 36, PAIRS = 5;

/**
 * radius: of the rim, in metres. from, to: where it lies on the axle (x). out: 1 when its outer face looks to +x, else -1.
 * Gives { position, normal, color, index }: arrays for one wheel around the x axis. color: how much light gets there.
 */
export function rimShape({ radius: R, from, to, out = 1 }) {
  const position = [], normal = [], color = [], index = [], face = out > 0 ? to : from, deep = Math.min(.15, (to - from) * .75);
  // a: metres inward from the outer face; r: from the axle; t: around it
  const put = (a, r, t, n, light) => { position.push(face - out * a, r * Math.cos(t), r * Math.sin(t)); const l = Math.hypot(...n) || 1; normal.push(...n.map((v) => v / l)); color.push(light, light, light); return position.length / 3 - 1; };
  // (the corners of a quad go round so that its front looks along its normals)
  const quad = (a, b, c, d) => {
    const at = (i) => position.slice(i * 3, i * 3 + 3), [p, q, r] = [at(a), at(b), at(c)], u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k]), n = normal.slice(a * 3, a * 3 + 3);
    const front = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2] > 0;
    index.push(...(front ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
  };
  /** A ring around the axle from (a0, r0) to (a1, r1); its normal: axial outward and radial part. */
  const ring = (a0, r0, a1, r1, [na, nr], light0, light1 = light0, steps = ROUND) => {
    let before = null;
    for (let i = 0; i <= steps; i++) {
      const t = TURN * i / steps, n = [na * out, nr * Math.cos(t), nr * Math.sin(t)], now = [put(a0, r0, t, n, light0), put(a1, r1, t, n, light1)];
      if (before) quad(before[0], now[0], now[1], before[1]);
      before = now;
    }
  };
  ring(.004, R, 0, R - .006, [.6, .8], .9); ring(0, R - .006, .003, R - .019, [1, -.1], 1); // the lip
  ring(.003, R - .019, deep, R - .045, [.12, -1], .55, .05); // the bowl
  ring(deep, R - .045, deep, .02, [1, 0], .05, .12, 18); // what is behind the spokes: a brake disc in the dark
  const HUB = .058, END = R - .016;
  // [along, inward from the face, half width]: a spoke is a little hollow, thick at the hub and thin at the lip
  const line = [[0, .034, .021], [.5, .024, .0145], [1, .006, .0125]];
  for (let k = 0; k < PAIRS * 2; k++) {
    const pair = TURN * Math.floor(k / 2) / PAIRS, way = k % 2 ? 1 : -1, t0 = pair + way * .24, t1 = pair + way * .30;
    const cut = line.map(([s, a, half]) => {
      const r = HUB * .8 + (END - HUB * .8) * s, t = t0 + (t1 - t0) * s, wide = half / r; // (as an angle)
      return { a, r, t, wide };
    });
    for (let i = 1; i < cut.length; i++) {
      const p = cut[i - 1], q = cut[i], side = (s) => { const t = p.t + s * Math.PI / 2; return [0, Math.cos(t), Math.sin(t)]; };
      for (const s of [-1, 1]) {
        const lean = side(s), n = [out, lean[1] * .5, lean[2] * .5], edge = [out * .15, lean[1], lean[2]], light = [p, q].map((c) => .72 + .28 * (c.r / R));
        const ridge = [p, q].map((c, j) => put(c.a - .004, c.r, c.t, n, light[j])), rim = [p, q].map((c, j) => put(c.a + .003, c.r, c.t + s * c.wide, n, light[j]));
        quad(ridge[0], rim[0], rim[1], ridge[1]);
        const top = [p, q].map((c) => put(c.a + .003, c.r, c.t + s * c.wide, edge, .42)), low = [p, q].map((c) => put(c.a + .034, c.r, c.t + s * c.wide * .8, edge, .12));
        quad(top[0], low[0], low[1], top[1]);
      }
    }
  }
  ring(.036, HUB, .02, HUB - .012, [.5, 1], .6, .85, 15); ring(.02, HUB - .012, .018, .001, [1, 0], .85, .8, 15); // the hub
  return { position, normal, color, index };
}
