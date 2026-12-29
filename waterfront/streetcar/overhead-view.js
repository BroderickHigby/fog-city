// One merged mesh for an overhead line placed by overhead.mjs: bracket-arm poles, a stay under each arm,
// hangers and the contact wire. Colours as the Embarcadero's (track-view.js). One draw call.
import * as T from 'three';
import { OVERHEAD } from './overhead.mjs';

const POLE = [0x35 / 255, 0x67 / 255, 0x87 / 255], WIRE = [0x22 / 255, 0x24 / 255, 0x23 / 255];

/**
 * poles: placePoles(); wire: wireLine() points. base(x, z): the sidewalk under a pole; railTop(x, z): the rail
 * top under the wire. Returns a BufferGeometry with position, normal and color.
 */
export function overheadGeometry(poles, wire, { base, railTop }) {
  const pos = [], nor = [], col = [];
  const tube = (a, c, r, rgb, sides = 4) => {
    const ax = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], l = Math.hypot(...ax);
    if (l < 1e-6) return;
    const u = ax.map((v) => v / l), ref = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const v = [u[1] * ref[2] - u[2] * ref[1], u[2] * ref[0] - u[0] * ref[2], u[0] * ref[1] - u[1] * ref[0]], vl = Math.hypot(...v);
    const vv = v.map((x) => x / vl), w = [u[1] * vv[2] - u[2] * vv[1], u[2] * vv[0] - u[0] * vv[2], u[0] * vv[1] - u[1] * vv[0]];
    const dir = (k) => { const t = (2 * Math.PI * k) / sides; return [0, 1, 2].map((i) => vv[i] * Math.cos(t) + w[i] * Math.sin(t)); };
    for (let k = 0; k < sides; k++) {
      const d0 = dir(k), d1 = dir(k + 1), p = (o, d) => [o[0] + r * d[0], o[1] + r * d[1], o[2] + r * d[2]];
      // outward faces, wound counter-clockwise seen from outside
      const quad = [[p(a, d0), d0], [p(c, d0), d0], [p(c, d1), d1], [p(a, d1), d1]];
      for (const i of [0, 2, 1, 0, 3, 2]) { pos.push(...quad[i][0]); nor.push(...quad[i][1]); col.push(...rgb); }
    }
  };
  for (const p of poles) {
    const y = base(p.x, p.z), armY = y + OVERHEAD.arm, top = y + OVERHEAD.top;
    const ex = p.hx + (p.hx - p.x) * (0.6 / Math.max(1, Math.abs(p.u))), ez = p.hz + (p.hz - p.z) * (0.6 / Math.max(1, Math.abs(p.u)));
    tube([p.x, y, p.z], [p.x, top, p.z], 0.13, POLE, 8);
    tube([p.x, armY, p.z], [ex, armY, ez], 0.05, POLE, 6);
    tube([p.x, armY + 0.5, p.z], [p.x + (ex - p.x) * 0.55, armY, p.z + (ez - p.z) * 0.55], 0.022, POLE, 4);
    tube([p.hx, armY, p.hz], [p.hx, railTop(p.hx, p.hz) + OVERHEAD.wire, p.hz], 0.018, WIRE, 4);
  }
  for (let i = 1; i < wire.length; i++) {
    const [ax, az] = wire[i - 1], [bx, bz] = wire[i];
    tube([ax, railTop(ax, az) + OVERHEAD.wire, az], [bx, railTop(bx, bz) + OVERHEAD.wire, bz], 0.022, WIRE, 4);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}
