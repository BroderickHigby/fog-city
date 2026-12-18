// The cinema level's night lights: brighter street-light pools and lamp heads, a stronger Coit Tower flood,
// and a little more on the other floodlit landmarks. It changes only the strength uniforms of the
// night-lights module's own materials (waterfront/night-lights/, found by their names), never their code,
// and only on the cinema level. Landmarks stream in, so it looks again now and then.
const SCAN_EVERY = 1500; // ms

/** Scale `night-*` materials in `scene` by the cinema `lights` numbers. Returns { tick(), info() }. */
export function cinemaLights(scene, lights) {
  let next = 0;
  const seen = new WeakSet();
  const counts = { pools: 0, heads: 0, coit: 0, floods: 0 };
  function scale(m, k, extra) {
    if (seen.has(m)) return false;
    const col = m.uniforms?.uColor?.value;
    if (!col?.isColor) return false;
    seen.add(m);
    col.multiplyScalar(k);
    extra?.(m.uniforms);
    return true;
  }
  function scan() {
    scene.traverse((o) => {
      const m = o.material;
      if (!m || Array.isArray(m) || typeof m.name !== 'string' || !m.name.startsWith('night-')) return;
      if (m.name === 'night-street-pools') { if (scale(m, lights.pools)) counts.pools++; }
      else if (m.name === 'night-street-heads') { if (scale(m, lights.heads)) counts.heads++; }
      else if (m.name === 'night-flood-coit-tower') {
        // the real tower is lit to the lantern: raise the crown as well as the strength
        if (scale(m, lights.coit, (u) => { if (u.uCrown) u.uCrown.value = Math.max(u.uCrown.value, lights.coitCrown); })) counts.coit++;
      } else if (m.name.startsWith('night-flood-')) { if (scale(m, lights.floods)) counts.floods++; }
    });
  }
  return {
    tick(now = performance.now()) { if (now >= next) { next = now + SCAN_EVERY; scan(); } },
    info: () => ({ ...counts }),
  };
}
