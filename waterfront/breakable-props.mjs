// The waterfront cab uses the street detail renderer's surveyed objects and stable IDs.
export function createBreakableProps(routeLamps) {
  const fallen = new Map(), candidates = new Map();
  let view;
  return {
    attach(next) { view = next; },
    begin() { candidates.clear(); },
    obstacle(prop, car) {
      if (fallen.has(prop.id)) return null;
      const circle = { x:prop.x, z:prop.z, r:prop.r, person:false };
      // (a signal pole breaks too, at its own speed (src/sim/props.ts, 7 m/s): a pole at a corner's kerb must not stop a race dead)
      if (prop.kind !== 'tree' && prop.kind !== 'sign' && prop.kind !== 'lamp' && prop.kind !== 'signal') return circle;
      const threshold = Number.isFinite(prop.breakSpeed) ? Math.max(1.5,prop.breakSpeed) : 8.5; // (a grown tree: 19 mph, 2026-12-25; it was 29)
      if (Math.hypot(car.speed, car.lateral) < threshold || !(prop.kind==='lamp' ? routeLamps : view)) return circle;
      candidates.set(prop.id,{prop,threshold});
      return { ...circle, body:{ key:prop.id, x:prop.x, z:prop.z, vx:0, vz:0, mass:prop.mass,breakSpeed:threshold } };
    },
    update(contacts) {
      for (const hit of contacts) {
        const candidate=candidates.get(hit.key);
        if (!candidate || hit.speed < candidate.threshold || fallen.has(hit.key)) continue;
        const renderer = candidate.prop.kind==='lamp' ? routeLamps : view;
        if (renderer.topple(candidate.prop,-hit.nx,-hit.nz)) fallen.set(hit.key,candidate.prop);
      }
    },
    reset() { fallen.clear(); candidates.clear(); routeLamps?.reset(); view?.reset(); },
    count() { return fallen.size; },
  };
}
