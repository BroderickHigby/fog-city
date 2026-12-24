// Which walkable decks lie under a point. Four wheels of every car, each walker's next steps and each
// posed shoe ask this, so plain decks are binned finely; most of a 32 m cell's decks are nowhere near.
const COARSE = 32, FINE = 8;
const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
const inPoly = (x, z, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
  return inside;
};

/**
 * `surfaces`: { poly, top } or, with a height of their own, { poly, heightAt(x, z) } (a number or null);
 * `bed` surfaces take their height from `lawnHeight(bed, x, z)`. Returns the top at (x, z), or null.
 */
export function deckTops(surfaces, lawnHeight) {
  const plain = new Map(), own = new Map();
  for (const s of surfaces) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of s.poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    // Analytic ramps and floats keep their own endpoint and rail tolerance: any point of their coarse cells asks them.
    const bins = s.heightAt ? own : plain, cell = s.heightAt ? COARSE : FINE, entry = { s, x0, z0, x1, z1 };
    for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
      const k = key(cx, cz), list = bins.get(k);
      if (list) list.push(entry); else bins.set(k, [entry]);
    }
  }
  return (x, z) => {
    let best = null;
    const near = plain.get(key(Math.floor(x / FINE), Math.floor(z / FINE)));
    if (near) for (const e of near) {
      if (x < e.x0 || x > e.x1 || z < e.z0 || z > e.z1 || !inPoly(x, z, e.s.poly)) continue;
      const top = e.s.bed ? lawnHeight(e.s.bed, x, z) : e.s.top;
      if (top != null && (best === null || top > best)) best = top;
    }
    const analytic = own.get(key(Math.floor(x / COARSE), Math.floor(z / COARSE)));
    if (analytic) for (const e of analytic) {
      const top = e.s.heightAt(x, z);
      if (top != null && (best === null || top > best)) best = top;
    }
    return best;
  };
}
