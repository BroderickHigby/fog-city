// The planted edge of the Palace lagoon: reed and papyrus clumps standing in the shallows and
// low shrub mounds on the bank behind the stones, in drifts with open gaps between them (as in
// the Commons photographs by Dietmar Rabich and King of Hearts). Two instanced draws, no images.
import * as T from 'three';
import site from './site.json' with {type:'json'};

const LAGOON_LEVEL = 1.65;

function inRing(x,z,ring) {
  let inside=false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i], [c,d]=ring[j];
    if ((b>z)!==(d>z) && x < a+(c-a)*(z-b)/(d-b)) inside=!inside;
  }
  return inside;
}
export const isLagoonWater = (x,z) => inRing(x,z,site.shore) && !site.islands.some(r=>inRing(x,z,r));

/** One reed clump: blades fanning out from a tight base, wound both ways (no back-face holes). */
export function reedClumpGeometry(blades = 16, seed = 3) {
  let s = seed;
  const rnd = () => { s = (Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; };
  const pos = [], col = [];
  for (let i = 0; i < blades; i++) {
    const a = i / blades * Math.PI * 2 + rnd() * .5, lean = .08 + .28 * rnd(), h = .55 + .6 * rnd(), w = .05 + .04 * rnd();
    const dx = Math.cos(a), dz = Math.sin(a), tx = -dz * w, tz = dx * w;
    const spread = .05 + .22 * rnd(), bx = dx * spread, bz = dz * spread, top = [dx * lean * h, h, dz * lean * h];
    const tone = .75 + .35 * rnd();
    for (const tri of [[[bx - tx, 0, bz - tz], [bx + tx, 0, bz + tz], top], [[bx + tx, 0, bz + tz], [bx - tx, 0, bz - tz], top]])
      for (const [k, p] of tri.entries()) { pos.push(...p); const lift = k === 2 ? 1.25 : .7; col.push(tone * lift, tone * lift, tone * lift); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Clump and mound positions along the mapped shore and the two islands. */
export function lagoonEdgePlan() {
  const reeds = [], mounds = [];
  let s = 1915;
  const rnd = () => { s = (Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; };
  for (const ring of [site.shore, ...site.islands]) for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], [a, b] = ring[(i + 1) % ring.length], L = Math.hypot(a - x, b - z);
    if (L < .01) continue;
    let nx = -(b - z) / L, nz = (a - x) / L;                       // a side normal; flip it to point into the water
    if (!isLagoonWater(x + (a - x) * .5 + nx * .8, z + (b - z) * .5 + nz * .8)) { nx = -nx; nz = -nz; }
    for (let t = 0; t < L; t += .8) {
      const px = x + (a - x) * t / L, pz = z + (b - z) * t / L;
      // Drifts: a slow wave along the shore decides planted and open stretches.
      const drift = Math.sin(px * .061 + pz * .043) + Math.sin(px * .023 - pz * .071 + 1.7) * .8;
      if (drift > -.35) {
        const out = .3 + .9 * rnd();
        reeds.push({ x: px + nx * out + (rnd() - .5) * .5, z: pz + nz * out + (rnd() - .5) * .5, scale: .8 + .9 * rnd() * (drift > .6 ? 1.4 : 1), turn: rnd() * 6.3, tone: rnd() });
      }
      if (drift > .2 && rnd() < .45) {
        const back = 1.6 + 1.6 * rnd();
        mounds.push({ x: px - nx * back, z: pz - nz * back, r: .7 + .8 * rnd(), tone: rnd() });
      }
    }
  }
  return { reeds, mounds };
}

export function createLagoonEdge(heightAt) {
  const group = new T.Group();
  group.name = 'Palace lagoon planted edge';
  const { reeds, mounds } = lagoonEdgePlan();
  const m = new T.Object3D(), colour = new T.Color();
  const reedMesh = new T.InstancedMesh(reedClumpGeometry(),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: T.DoubleSide }), reeds.length);
  reeds.forEach((r, i) => {
    m.position.set(r.x, LAGOON_LEVEL - .12, r.z); m.rotation.set(0, r.turn, 0); m.scale.setScalar(r.scale * 1.3); m.updateMatrix();
    reedMesh.setMatrixAt(i, m.matrix);
    reedMesh.setColorAt(i, colour.setRGB(.20 + .12 * r.tone, .27 + .10 * r.tone, .10 + .03 * r.tone));
  });
  reedMesh.name = 'Lagoon reeds and papyrus'; reedMesh.computeBoundingSphere(); reedMesh.receiveShadow = true;
  group.add(reedMesh);
  const moundMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1),
    new T.MeshStandardMaterial({ roughness: .95, flatShading: false }), mounds.length);
  mounds.forEach((d, i) => {
    m.position.set(d.x, heightAt(d.x, d.z) - d.r * .15, d.z); m.rotation.set(0, d.tone * 6, 0); m.scale.set(d.r * 1.3, d.r * .7, d.r * 1.1); m.updateMatrix();
    moundMesh.setMatrixAt(i, m.matrix);
    moundMesh.setColorAt(i, colour.setRGB(.11 + .07 * d.tone, .17 + .07 * d.tone, .07 + .02 * d.tone));
  });
  moundMesh.name = 'Lagoon bank shrubs'; moundMesh.computeBoundingSphere(); moundMesh.castShadow = true; moundMesh.receiveShadow = true;
  group.add(moundMesh);
  return group;
}
