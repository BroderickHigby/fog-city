// Search & park, during a run: the block's painted bays (white lines on the road: the lane side and the two
// ends) and the red curb where a curb is red (a tow-away side, beside a hydrant). The street-cleaning side is
// not painted: its signs say it, and so does the run box. The bay the car stands in fills in as it settles.
// It only draws what park.mjs decided (the resolved bays, the run's state): the rules stay there.
// Frame rules (README.md): unlit materials, everything made here once and shared, nothing made in update.
import * as T from 'three';
import { park } from './park.mjs';

// (measured in the game with __waterfront.drawnHeight on the blocks: the city's road ribbon is drawn about
// 0.155 m over the ground the sim reads, the sidewalk's top 0.23 m over the road)
const ROAD = 0.155;      // m: the drawn road over ground(x, z)
const RISE = 0.23;       // m: the sidewalk's top over the road
const LIFT = 0.025;      // m: paint over the road, clear of its triangles
const LINE = 0.12;       // m: a bay's painted line

export function createParkView({ challenge: ch, scene, ground }) {
  const R = park.rules, geoms = [], mats = [];
  const mat = (o) => { const m = new T.MeshBasicMaterial({ toneMapped: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o }); mats.push(m); return m; };
  const root = new T.Group();
  root.name = 'park-run';
  // a point of a bay's frame: `a` m along it from its middle, `o` m out toward its curb
  const at = (b, a, o) => ({ x: b.x + b.along.x * a + b.out.x * o, z: b.z + b.along.z * a + b.out.z * o });

  function strip(out, b, a0, o0, a1, o1, w, lift = LIFT, rise = 0) {
    const len = Math.hypot(a1 - a0, o1 - o0), da = (a1 - a0) / len, dO = (o1 - o0) / len, pa = -dO * w / 2, po = da * w / 2;
    const k = Math.max(1, Math.ceil(len / 0.8));
    let prev = null;
    for (let i = 0; i <= k; i++) {
      const a = a0 + da * len * i / k, o = o0 + dO * len * i / k, p = at(b, a + pa, o + po), q = at(b, a - pa, o - po);
      const l = [p.x, ground(p.x, p.z) + ROAD + lift + rise, p.z], r = [q.x, ground(q.x, q.z) + ROAD + lift + rise, q.z];
      if (prev) out.push(...prev[0], ...prev[1], ...r, ...prev[0], ...r, ...l);
      prev = [l, r];
    }
  }
  const mesh = (data, material) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(data, 3));
    geoms.push(g);
    root.add(new T.Mesh(g, material));
  };

  const L2 = R.bayLength / 2, W2 = R.bayWidth / 2, h = LINE / 2;
  const lines = [], red = [];
  for (const b of ch.bays) {
    strip(lines, b, -L2, -W2 + h, L2, -W2 + h, LINE);      // the lane side
    strip(lines, b, -L2 + h, -W2, -L2 + h, W2, LINE);      // the two ends
    strip(lines, b, L2 - h, -W2, L2 - h, W2, LINE);
    // red curb: its face and the edge of its top along the bay (the curb line is R.bayOut out from the bay's middle)
    if (b.verdict?.code === 'tow' || b.why === 'hydrant') {
      strip(red, b, -L2, R.bayOut + 0.15, L2, R.bayOut + 0.15, 0.3, 0.012, RISE);
      for (let i = 0; i < 8; i++) {
        const a0 = -L2 + R.bayLength * i / 8, a1 = -L2 + R.bayLength * (i + 1) / 8, p0 = at(b, a0, R.bayOut - 0.03), p1 = at(b, a1, R.bayOut - 0.03);
        const y0 = ground(p0.x, p0.z) + ROAD, y1 = ground(p1.x, p1.z) + ROAD;
        red.push(p0.x, y0, p0.z, p1.x, y1, p1.z, p1.x, y1 + RISE + 0.012, p1.z, p0.x, y0, p0.z, p1.x, y1 + RISE + 0.012, p1.z, p0.x, y0 + RISE + 0.012, p0.z);
      }
    }
  }
  mesh(lines, mat({ color: 0xf4f1e8 }));
  if (red.length) mesh(red, mat({ color: 0xd8322a }));

  // the bay the car is in: a fill that grows with the settle (one mesh, moved; its plane is 1 x 1, scaled)
  const fillGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  geoms.push(fillGeo);
  const fillMat = mat({ color: new T.Color(park.colour), transparent: true, opacity: 0.25, depthWrite: false });
  const fill = new T.Mesh(fillGeo, fillMat);
  fill.visible = false;
  root.add(fill);
  scene.add(root);

  return {
    update(st) {
      const b = st?.bay;
      fill.visible = Boolean(b);
      if (!b) return;
      const k = Math.min(1, (st.still ?? 0) / R.settle);
      fill.position.set(b.x, ground(b.x, b.z) + ROAD + LIFT + 0.01, b.z);
      fill.rotation.y = -b.heading;
      fill.scale.set(R.bayWidth - LINE * 2, 1, (R.bayLength - LINE * 2) * (0.15 + 0.85 * k));
      fillMat.opacity = 0.18 + 0.3 * k;
    },
    dispose() {
      scene.remove(root);
      for (const g of geoms) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
