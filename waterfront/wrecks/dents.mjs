// Bent metal on the player's car: where a big crash hit, the body goes in and folds. Render only: nothing here feeds the
// sim, and damage never changes how the car drives (owner, 2026-12-24). Pure: no three.js. dent-shader.js draws it.
export const DENT = Object.freeze({ from: 11, full: 32, least: .05, most: .17, marks: 4, reach: Object.freeze([.85, .6, .75]), near: .9 }); // m/s; m

export const createDents = () => ({ list: [] });

/** Mark a crash: hit { x, z } on the body (car frame, x right, z back), speed m/s. The same place gets worse. */
export function addDent(dents, hit) {
  if (!hit || hit.x === undefined || !(hit.speed >= DENT.from)) return false;
  const depth = DENT.least + (DENT.most - DENT.least) * Math.min(1, (hit.speed - DENT.from) / (DENT.full - DENT.from));
  const old = dents.list.find((d) => Math.hypot(d.x - hit.x, d.z - hit.z) < DENT.near);
  if (old) { old.depth = Math.min(DENT.most, Math.max(old.depth, depth) + .02); return true; }
  dents.list.push({ x: hit.x, y: .62, z: hit.z, depth });
  if (dents.list.length > DENT.marks) dents.list.shift();
  return true;
}

/** How far in the metal is at a place on the body, m, before the folds (the shader's own sum). */
export function dentAt(dents, x, y, z) {
  let most = 0;
  for (const d of dents.list) {
    const r = Math.hypot((x - d.x) / DENT.reach[0], (y - d.y) / DENT.reach[1], (z - d.z) / DENT.reach[2]);
    if (r >= 1) continue;
    const k = 1 - r * r;
    most = Math.max(most, d.depth * k * k);
  }
  return most;
}
