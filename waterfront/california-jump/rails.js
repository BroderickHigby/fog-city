// The California line's track in the street for the trailer takes (detail.mjs; look check 4K: "the road is a flat
// dark surface without cable car rails, the centre slot"): on both tracks, two polished rail heads and the cable slot
// between them, laid on the road from below Stockton St to above Mason St. One mesh, two materials, about 3,000
// triangles. Only under ?trailer=california-jump with detail on; the game's own road is not changed.
import * as T from 'three';
import { LINE } from './line.mjs';

// (LIFT: the road mesh stands 0.148 m over the ground the sim reads (a probe at the crossing, 2026-12-01); 1.2 cm over it)
const STEP = 2, HEAD = 0.065, SLOT = 0.022, LIFT = 0.16;

export function createCaliforniaRails(scene, { route, ground, lip, from = -260, to = 240 }) {
  const steel = { pos: [], nrm: [] }, slot = { pos: [], nrm: [] };
  // a strip `w` wide, `c` metres right of travel from the street centre
  function strip(out, c, w) {
    let prev = null;
    for (let u = from; u <= to + 1e-6; u += STEP) {
      const a = route.at(lip + u, c - w / 2), b = route.at(lip + u, c + w / 2);
      const pa = [a.x, ground(a.x, a.z) + LIFT, a.z], pb = [b.x, ground(b.x, b.z) + LIFT, b.z];
      if (prev) {
        const [qa, qb] = prev;
        out.pos.push(...qa, ...qb, ...pa, ...qb, ...pb, ...pa);
        for (let k = 0; k < 6; k++) out.nrm.push(0, 1, 0);
      }
      prev = [pa, pb];
    }
  }
  for (const side of [1, -1]) {
    const c = side * LINE.track;
    strip(steel, c - LINE.gauge / 2, HEAD);
    strip(steel, c + LINE.gauge / 2, HEAD);
    strip(slot, c, SLOT);
  }
  const group = new T.Group();
  group.name = 'California St cable car track';
  const make = (a, mat) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(a.pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(a.nrm, 3));
    g.computeBoundingSphere();
    const m = new T.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
    return a.pos.length / 9;
  };
  const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const triangles = make(steel, new T.MeshStandardMaterial({ name: 'california rail heads', color: '#9a9690', metalness: 0.85, roughness: 0.32, ...off }))
    + make(slot, new T.MeshStandardMaterial({ name: 'california cable slot', color: '#0c0c0d', metalness: 0.2, roughness: 0.9, ...off }));
  scene.add(group);
  return { group, triangles };
}
