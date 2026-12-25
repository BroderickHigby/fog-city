// Bits of paper: a pop of them where something good happened. Pieces of the shared boxes, blown up, fluttering down, gone in
// two seconds. Nobody has to clear them away.
const COLORS = Object.freeze(['#ff5b4d', '#ffd34d', '#4fd18b', '#58a6ff', '#c79bff', '#ffffff']);
export const CONFETTI = Object.freeze({ most: 120, life: 2.2, gravity: 7, drag: 1.9 });

export function createConfetti(pool, { rand = Math.random } = {}) {
  let block = null, next = 0;
  const bits = [];
  return {
    /** `n` pieces from (x, y, z), going up at `up` m/s and out at `out`, with `along` [vx, vz] of whatever burst. */
    burst(x, y, z, { n = 40, up = 6, out = 3, along = [0, 0], colors = COLORS, size = 0.2 } = {}) {
      block ??= pool.take(CONFETTI.most);
      if (!block) return;
      for (let k = 0; k < n; k++) {
        const i = next++ % CONFETTI.most, a = rand() * Math.PI * 2, o = out * (0.3 + rand());
        bits[i] = { x, y, z, vx: Math.cos(a) * o + along[0], vy: up * (0.5 + 0.7 * rand()), vz: Math.sin(a) * o + along[1], a: rand() * 6, w: 4 + rand() * 9, age: 0, life: CONFETTI.life * (0.6 + 0.5 * rand()), size: size * (0.7 + 0.6 * rand()) };
        block.tint(i, colors[Math.floor(rand() * colors.length)]);
      }
    },
    /** What is still in the air goes at once. */
    clear() { block?.free(); block = null; bits.length = 0; next = 0; },
    frame(dt) {
      if (!block) return;
      let live = 0;
      for (let i = 0; i < bits.length; i++) {
        const b = bits[i];
        if (!b) continue;
        if ((b.age += dt) > b.life) { bits[i] = null; block.hide(i); continue; }
        live++;
        const keep = Math.exp(-CONFETTI.drag * dt);
        b.vx *= keep; b.vz *= keep; b.vy = b.vy * keep - CONFETTI.gravity * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.a += b.w * dt;
        const k = b.size * Math.min(1, (b.life - b.age) / 0.3), half = b.a / 2;
        block.put(i, b.x, b.y, b.z, [Math.sin(half) * 0.8, 0, Math.sin(half) * 0.6, Math.cos(half)], [k, k * 0.12, k * 0.7]);
      }
      if (!live) this.clear();
    },
    /** All of it gone at once (a race begins). */
    clear() { block?.free(); block = null; bits.length = 0; next = 0; },
  };
}
