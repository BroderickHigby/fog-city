// What the scenario `signals` looks at: the heads of the traffic lights that hang on mast arms, as the picture has them (the place
// and the color of every lens in the drawing lists), and the cars of the streets round them. Runs in the page before the game, with
// `pt` in reach (session.mjs addonScript). The drawing lists are there with ?perf only.
/* global pt */
{
  const KINDS = ['red', 'yellow', 'green']; // from the top lens down (src/render/street-furniture.ts)
  /**
   * The heads over the road within r metres of a place: [{ x, y, z, dir: [dx, dz], lit: ['green'] }]. y: metres above the street;
   * dir: the way the drivers go for whom it shines; lit: the lamps that are on (one, when the light is right).
   */
  pt.armLights = (x, z, r) => {
    const w = window.__waterfront, scene = window.__fcFrameTest?.scene, columns = new Map();
    if (!scene) return null;
    scene.traverse((mesh) => {
      if (!mesh.isInstancedMesh || mesh.name !== 'signal lenses' || !mesh.instanceColor) return;
      const m = mesh.instanceMatrix.array, e = mesh.matrixWorld.elements, c = mesh.instanceColor;
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 16, px = m[k + 12] + e[12], py = m[k + 13] + e[13], pz = m[k + 14] + e[14];
        if (!m[k + 5] || Math.hypot(px - x, pz - z) > r) continue;
        const key = px.toFixed(1) + ' ' + pz.toFixed(1);
        // (a lens looks along its own -z, against the way of its drivers)
        (columns.get(key) ?? columns.set(key, []).get(key)).push({ x: px, y: py, z: pz, dir: [m[k + 8], m[k + 10]], bright: Math.max(c.getX(i), c.getY(i), c.getZ(i)) });
      }
    });
    const out = [];
    for (const list of columns.values()) {
      list.sort((a, b) => b.y - a.y);
      // (three lenses one under the other make a head; the others at that place are of the walk signal)
      for (let n = 0; n + 2 < list.length; n++) {
        const head = list.slice(n, n + 3), [top, mid, low] = head;
        if (Math.abs(top.y - mid.y - .37) > .03 || Math.abs(mid.y - low.y - .37) > .03) continue;
        const up = mid.y - w.surfaceProbe([[mid.x, mid.z]])[0][0];
        if (up > 5) out.push({ x: +mid.x.toFixed(2), y: +up.toFixed(2), z: +mid.z.toFixed(2), dir: mid.dir.map((v) => +v.toFixed(3)), lit: KINDS.filter((_, i) => head[i].bright > .5) });
        n += 2;
      }
    }
    return out;
  };
  /** The moving cars within r metres: [[id, x, z, heading, speed], ...]. */
  pt.carsRound = (x, z, r) => window.__waterfront.vehiclesNear(x, z, r).traffic.map((v) => [v.id, +v.x.toFixed(1), +v.z.toFixed(1), +v.heading.toFixed(2), +v.speed.toFixed(1)]);
}
