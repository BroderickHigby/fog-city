// Sparks: metal on metal. Bright streaks that fly off, fall and are out in half a second. Thin boxes, each as long as it is fast.
// (Bits of the confetti in yellow, as it was first, read as gold tiles.)
export const SPARKS = Object.freeze({ most: 56, life: 0.55, gravity: 11, wide: 0.022, long: 0.05 });
/** From white hot to a red glow; more than 1 is brighter than the daylight on it. */
const HOT = Object.freeze([16, 9.5, 3.2]), OUT = Object.freeze([6, 1.3, 0.2]);

export function createSparks(pool, { rand = Math.random } = {}) {
  let block = null, next = 0;
  const list = [], turn = [0, 0, 0, 1], size = [0, 0, 0], color = [0, 0, 0];
  return {
    /** `n` of them from (x, y, z): out to all sides at `out` m/s, up at `up`, with `along` [vx, vz] of what they come from. */
    burst(x, y, z, { n = 14, out = 6, up = 3.6, along = [0, 0] } = {}) {
      block ??= pool.take(SPARKS.most);
      if (!block) return;
      for (let k = 0; k < n; k++) {
        const a = rand() * Math.PI * 2, o = out * (0.35 + rand());
        list[next++ % SPARKS.most] = { x, y, z, vx: Math.cos(a) * o + along[0], vy: up * (0.1 + 1.1 * rand()), vz: Math.sin(a) * o + along[1], age: 0, life: SPARKS.life * (0.5 + 0.8 * rand()) };
      }
    },
    frame(dt) {
      if (!block) return;
      let live = 0;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!b) continue;
        if ((b.age += dt) > b.life) { list[i] = null; block.hide(i); continue; }
        live++;
        b.vy -= SPARKS.gravity * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        // (the box's long side is its z: turned the shortest way onto where it flies)
        const v = Math.hypot(b.vx, b.vy, b.vz) || 1, w = 1 + b.vz / v, d = Math.hypot(b.vy / v, b.vx / v, w) || 1, k = b.age / b.life;
        turn[0] = -b.vy / v / d; turn[1] = b.vx / v / d; turn[3] = w / d;
        size[0] = size[1] = SPARKS.wide * (1 - 0.6 * k); size[2] = Math.max(0.05, v * SPARKS.long);
        for (let c = 0; c < 3; c++) color[c] = HOT[c] + (OUT[c] - HOT[c]) * k;
        block.put(i, b.x, b.y, b.z, turn, size); block.tint(i, color);
      }
      if (!live) this.clear();
    },
    /** All of them gone at once. */
    clear() { block?.free(); block = null; list.length = 0; next = 0; },
    info: () => ({ live: list.filter(Boolean).length }),
  };
}
