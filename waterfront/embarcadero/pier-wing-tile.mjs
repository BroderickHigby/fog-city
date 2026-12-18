import { planWingCut } from './pier-wing-site.mjs';

export function createPierWingTile(createFront,{planCut=planWingCut,deferCut=false,mountRelief}={}) {
  const prepared = new WeakMap(), fronts = new Map(), detachRelief = new WeakMap();
  let night = 0;
  return {
    prepare(tile, geometry, matrix, group) {
      const cut = planCut(tile,geometry,matrix);
      if (!cut) return;
      if (!deferCut) cut();
      prepared.set(group,deferCut ? cut : null);
    },
    mount(group) {
      if (!prepared.has(group) || fronts.has(group)) return;
      // At readiness the native renderer has already ranked the uncut entry wall
      // for its LOD. Cut before first draw, without reranking adjacent walls.
      prepared.get(group)?.();
      prepared.delete(group);
      if (mountRelief) detachRelief.set(group,mountRelief(group));
      const front = createFront();
      fronts.set(group,front);
      group.add(front);
      front.userData.setNight(night);
    },
    setNight(value) {
      night = value;
      for (const front of fronts.values()) front.userData.setNight(value);
    },
    unload(group) {
      prepared.delete(group);
      detachRelief.get(group)?.();
      detachRelief.delete(group);
      const front = fronts.get(group);
      if (front) {
        fronts.delete(group);
        front.removeFromParent();
        front.userData.dispose();
      }
    },
  };
}
