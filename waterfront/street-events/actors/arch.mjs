// A checkered arch across the whole street, 36 ft high with a big gold coin turning on top of it: everybody knows what that is,
// from as far as it can be seen. Its two legs stand on the curbs, nothing stands in the road but a painted line. It rises out of the ground, and it
// either bursts (its checks fly up and off, the coin with them) or folds up again. Made of the shared boxes; pure: it only puts.
//
//   const arch = createArch(env, { route, s, width });    null when so many boxes are not free
//   arch.step(dt); arch.draw()       arch.burst(speed) (m/s along the road: the pieces fly on ahead of whoever ran through)
//   arch.fold(); arch.end()          arch.state 'up' | 'burst' | 'folding' | 'gone'
export const ARCH = Object.freeze({
  cell: 1.2, legs: 6, rows: 3, thick: 0.7, // the size of a check (m), checks in a leg, rows in the beam, its depth
  line: 1.05, // a check of the line on the road (m)
  curb: 1.05, // a leg's middle stands so far outside the curb (m)
  riseS: 0.9, foldS: 0.8, flyS: 2.1, gravity: 9,
  over: 2.3, // (a piece that comes down is gone at this height: over everybody's head)
  coin: 3.6, // the coin on top, times an ordinary one (13 ft across: the first thing one sees of it)
});
const INK = '#14171b', PAPER = '#ffffff', RIM = '#ff4a2e', GOLD = '#ffc531';
/** The checks of the arch over a street `width` m wide: [{ u (m to the right), h (its middle over the ground there), w, t, d, color, leg }]. */
export function checksOf(width, A = ARCH) {
  const out = [], out2 = width / 2 + A.curb, c = A.cell, n = Math.round((2 * out2 + c) / c), w = (2 * out2 + c) / n, top = A.legs * c;
  for (const side of [-1, 1]) for (let i = 0; i < A.legs; i++) out.push({ u: side * out2, h: (i + 0.5) * c, w: c, t: c, d: c, color: i % 2 ? PAPER : INK, leg: true });
  for (let r = 0; r < A.rows; r++) for (let i = 0; i < n; i++) out.push({ u: -out2 - c / 2 + (i + 0.5) * w, h: top + (r + 0.5) * c, w, t: c, d: A.thick, color: (r + i) % 2 ? INK : PAPER, leg: false });
  const long = (2 * out2 + c + 0.3) / 5; // (its colored edges, in five pieces: they fly too)
  for (const h of [top - 0.17, top + A.rows * c + 0.17]) for (let i = 0; i < 5; i++) out.push({ u: (i - 2) * long, h, w: long, t: 0.34, d: A.thick + 0.25, color: h > top ? GOLD : RIM, leg: false });
  // (and the line on the road)
  const across = Math.round(width / A.line), l = width / across;
  for (let r = 0; r < 2; r++) for (let i = 0; i < across; i++) out.push({ u: -width / 2 + (i + 0.5) * l, a: (r - 0.5) * A.line, h: 0.075, w: l, t: 0.03, d: A.line, color: (r + i) % 2 ? PAPER : INK, line: true });
  return out;
}
const ease = (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; // (a little too far, and back)

export function createArch(env, { route, s, width }) {
  const checks = checksOf(width), block = env.actors.boxes.take(checks.length);
  if (!block) return null;
  const gold = env.actors.coins.take(1), mid = route.at(s), floor = env.ground(mid.x, mid.z);
  // (the beam lies level on the higher leg; each leg stands on its own ground)
  const feet = checks.filter((c) => c.leg).map((c) => { const p = route.at(s, c.u); return env.ground(p.x, p.z); }), base = Math.max(floor, ...feet);
  const bits = checks.map((c, i) => {
    const p = route.at(s + (c.a ?? 0), c.u), foot = c.leg || c.line ? env.ground(p.x, p.z) : base;
    block.tint(i, c.color);
    return { x: p.x, z: p.z, y: foot + c.h, foot, size: [c.w, c.t, c.d], leg: c.leg, line: Boolean(c.line), vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, a: 0, w: 0, life: 0 };
  });
  const high = base + (ARCH.legs + ARCH.rows) * ARCH.cell + 0.4, coin = { y: high + 0.62 * ARCH.coin, vy: 0, vx: 0, vz: 0, x: mid.x, z: mid.z };
  let t = 0, since = 0, state = 'up', dirty = true;
  const q = [0, 0, 0, 1], size = [1, 1, 1], arch = {
    state, x: mid.x, z: mid.z, high, boxes: checks.length,
    step(dt) {
      t += dt; since += dt;
      if (state === 'up') { if (t < ARCH.riseS + dt) dirty = true; return; }
      if (state === 'folding') { dirty = true; if (since > ARCH.foldS) arch.state = state = 'gone'; return; }
      if (state !== 'burst') return;
      dirty = true;
      for (const b of bits) { if (b.line) continue; b.vy -= ARCH.gravity * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.a += b.w * dt; }
      coin.vy -= ARCH.gravity * dt; coin.x += coin.vx * dt; coin.y += coin.vy * dt; coin.z += coin.vz * dt;
      if (since > ARCH.flyS) arch.state = state = 'gone';
    },
    draw() {
      if (state === 'gone') { if (dirty) { for (let i = 0; i < bits.length; i++) block.hide(i); gold?.hide(0); dirty = false; } return; }
      const up = state === 'up' ? (t >= ARCH.riseS ? 1 : Math.max(0.01, ease(t / ARCH.riseS))) : state === 'folding' ? Math.max(0.01, 1 - (since / ARCH.foldS) ** 2) : 1;
      if (gold) gold.put(0, coin.x, state === 'burst' ? coin.y : base + (coin.y - base) * up, coin.z, t * 2.2, ARCH.coin * (state === 'burst' ? Math.max(0.01, 1 - (since / 1.5) ** 3) : up));
      if (!dirty) return;
      dirty = false;
      for (let i = 0; i < bits.length; i++) {
        const b = bits[i];
        if (state !== 'burst') { block.put(i, b.x, b.foot + (b.y - b.foot) * up, b.z, mid.heading, b.size); continue; }
        if (b.line) { const k = Math.min(1, (ARCH.flyS - since) / 0.3); if (k <= 0) block.hide(i); else { size[0] = b.size[0]; size[1] = b.size[1]; size[2] = b.size[2] * k; block.put(i, b.x, b.y, b.z, mid.heading, size); } continue; }
        const k = Math.min(1, (b.life - since) / 0.5);
        if (k <= 0 || b.y < b.foot + ARCH.over && b.vy < 0) { block.hide(i); continue; }
        const half = b.a / 2, sn = Math.sin(half);
        q[0] = sn * b.ax; q[1] = sn * b.ay; q[2] = sn * b.az; q[3] = Math.cos(half);
        size[0] = b.size[0] * k; size[1] = b.size[1] * k; size[2] = b.size[2] * k;
        block.put(i, b.x, b.y, b.z, q, size);
      }
    },
    /** Someone ran through at `speed` m/s: it goes up in checks. (Its legs go straight up: people stand beside them.) */
    burst(speed = 20) {
      if (state !== 'up') return;
      arch.state = state = 'burst'; since = 0; dirty = true;
      const fx = Math.sin(mid.heading), fz = -Math.cos(mid.heading), along = Math.max(8, speed), r = env.rand;
      for (const b of bits) {
        if (b.line) continue;
        const go = b.leg ? 0 : along * (0.8 + 0.8 * r()), side = b.leg ? 0 : (r() - 0.5) * 9;
        b.vx = fx * go - fz * side; b.vz = fz * go + fx * side; b.vy = b.leg ? 9 + 5 * r() : 2 + 9 * r();
        const ax = r() - 0.5, ay = r() - 0.5, az = r() - 0.5, l = Math.hypot(ax, ay, az) || 1;
        b.ax = ax / l; b.ay = ay / l; b.az = az / l; b.w = 3 + 8 * r(); b.a = 0; b.life = b.leg ? 0.9 + 0.4 * r() : 1.2 + 0.9 * r();
      }
      coin.vy = 5; coin.vx = fx * along * 1.7; coin.vz = fz * along * 1.7; // (on ahead, to where the gold comes down)
    },
    fold() { if (state === 'up') { arch.state = state = 'folding'; since = 0; dirty = true; } },
    end() { block.free(); gold?.free(); arch.state = state = 'gone'; },
  };
  return arch;
}
