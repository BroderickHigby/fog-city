// Full-detail people for the California jump's trailer takes (detail.mjs; look check 4K: "the riders on the cable car
// are peg figures"). The game's skinned crowd bodies (park-life/near-bodies.js, public/models/crowd) for
//   - the California car's riders that cablecar-jump/riders.js does not draw: the seated riders on both outside
//     benches, the back half's board riders and the gripman (the car's instanced peg figures give way, car.hideRest);
//   - bystanders on both pavements of California St between the Powell St crossing and the lens.
// Most of them film the taxi with a phone held up (the owner's "riders who hold phones"); the rest watch it go over.
// Until every rider's outfit has loaded the peg figures stay. Only made under ?trailer=california-jump with detail on.
import * as T from 'three';
import { createNearBodies } from '../park-life/near-bodies.js';
import { ownWay, stand } from '../park-life/moves.mjs';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { sitBench } from '../park-life/moves.mjs';
import { filmPose, stepCrowd } from '../cablecar-jump/react.mjs';
import { californiaRiders } from './car.js';
import { bystanderSpots, PHONE_SHARE } from './people-plan.mjs';

const BOARD_Y = 0.49, POLE_X = 1.26, GRIP_Y = 1.86;

export function createCaliforniaPeople(scene, { car, route, ground, lip, bystanders = 10 }) {
  // the riders this module draws (californiaRiders rows: [kind, x, y, z, yaw, role, front])
  const rows = californiaRiders().filter(([, , , , , role, front]) => !(role === 'board' && front));
  const spots = bystanderSpots(bystanders);
  const near = createNearBodies(scene, rows.length + spots.length);
  near.group.name = 'california jump people';
  const member = (i, h, phoneOk) => ({ seed: 104729 * (i + 11) + 7919, kind: 'adult', d: bodyDims({ height: h, build: ((i * 53) % 7) / 3 - 1 }), tone: (i * 0.618) % 1, phone: phoneOk && ((i * 0.618 + 0.31) % 1) < PHONE_SHARE });
  const riders = rows.map((r, i) => ({ row: r, m: member(i, 1.6 + ((i * 37) % 9) * 0.03, r[5] !== 'gripman') }));
  const people = spots.map((s, i) => ({ spot: s, m: member(i + 40, 1.58 + ((i * 29) % 11) * 0.03, true) }));
  people.forEach((e, i) => { e.m.d.own = ownWay(i); });
  // phones: a dark slab with a lit screen facing the holder
  const body = new T.BoxGeometry(0.155, 0.075, 0.009), screen = new T.PlaneGeometry(0.142, 0.064);
  const dark = new T.MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.4 });
  const lit = new T.MeshBasicMaterial({ color: '#cfe3ff', toneMapped: false });
  const phoneOf = new Map();
  for (const e of [...riders, ...people]) if (e.m.phone) {
    const g = new T.Group(), sc = new T.Mesh(screen, lit);
    sc.position.z = -0.0051; sc.rotation.y = Math.PI;
    g.add(new T.Mesh(body, dark), sc); g.visible = false; g.name = 'california jump phone'; near.group.add(g);
    phoneOf.set(e.m, g);
  }
  let hidden = false, crowdW = { film: 0, cheer: 0 }, drawn = 0;
  const v1 = new T.Vector3(), v2 = new T.Vector3();
  const toWorld = (feet, wh, p, out) => { const c = Math.cos(-wh), s = Math.sin(-wh); return out.set(feet.x + p[0] * c + p[2] * s, feet.y + p[1], feet.z - p[0] * s + p[2] * c); };
  const localOf = (feet, wh) => {
    const fx = Math.sin(wh), fz = -Math.cos(wh), rx = Math.cos(wh), rz = Math.sin(wh);
    return (p) => { const dx = p.x - feet.x, dz = p.z - feet.z; return [dx * rx + dz * rz, p.y - feet.y, -(dx * fx + dz * fz)]; };
  };
  // a rider's feet and facing in the world, from the car's own frame (the peg figures face -z of their yaw)
  function riderFrame([kind, x, y, z, yaw]) {
    const sit = kind === 'sit';
    const feet = car.spot([x, sit ? BOARD_Y : y, z], new T.Vector3());
    const q = car.spot([x - Math.sin(yaw), sit ? BOARD_Y : y, z - Math.cos(yaw)], v1);
    const wh = Math.atan2(q.x - feet.x, -(q.z - feet.z));
    return { feet, wh, sit };
  }
  function pose(e, frame, taxi, film) {
    const { m } = e, { feet, wh } = frame, toLocal = localOf(feet, wh);
    const at = taxi ? toLocal({ x: taxi.x, y: taxi.y + 0.8, z: taxi.z }) : null;
    let base;
    const row = e.row;
    if (row && frame.sit) base = sitBench(m.d, { seat: row[2] - BOARD_Y - 0.075 });
    else if (row && row[5] === 'gripman') base = { hipY: m.d.hipY * 0.99, cBend: 0.08, handL: { c: [0.06, -0.3, -0.32] }, handR: { c: [-0.06, -0.3, -0.32] } };
    else if (row) {
      // a back board rider: the inner hand on the grab pole
      const s = Math.sign(row[1]) || 1, hold = s > 0 ? 'L' : 'R';
      const grip = toLocal(car.spot([s * POLE_X, GRIP_Y + (m.d.H - 1.72) * 0.6, row[3] + 0.12 * Math.sign(row[3] || 1)], v2));
      base = { hipY: m.d.hipY * 0.99, cLean: -s * 0.05, ['hand' + hold]: grip, ['elbow' + hold]: { c: [s > 0 ? -1 : 1, -0.6, 0.2] } };
      e.hold = hold;
    } else base = { ...stand(m.d), hTurn: (m.tone - 0.5) * 0.3 };
    const hold = e.hold ?? 'L';
    const out = film > 0.01 ? filmPose(base, hold, at, film, m.phone, m.d) : base;
    return { pose: out, hold };
  }
  function placePhone(e, frame, j, hold, taxi) {
    const g = phoneOf.get(e.m);
    if (!g) return;
    const on = crowdW.film > 0.05;
    g.visible = on;
    if (!on) return;
    const wr = hold === 'L' ? j.wrR : j.wrL, el = hold === 'L' ? j.elR : j.elL, l = Math.hypot(wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]) || 1;
    toWorld(frame.feet, frame.wh, [wr[0] + (wr[0] - el[0]) / l * 0.07, wr[1] + (wr[1] - el[1]) / l * 0.07 + 0.02, wr[2] + (wr[2] - el[2]) / l * 0.07], g.position);
    g.lookAt(taxi ? v1.set(taxi.x, taxi.y + 0.8, taxi.z) : toWorld(frame.feet, frame.wh, [0, 2, -8], v1));
  }
  const draw = (e, frame, j, p) => { e.wx = frame.feet.x; e.wy = frame.feet.y; e.wz = frame.feet.z; e.wh = frame.wh; e.pose = p; near.draw(e, j); };

  return {
    group: near.group,
    /** Each frame after the car's pose is set. taxi: { x, y, z } or null; crowd: { film, cheer } or null. */
    frame(dt, taxi, crowd) {
      crowdW = stepCrowd(crowdW, crowd ? { film: true } : null, dt);
      near.begin();
      const list = [...riders, ...people];
      const ready = near.choose(list);
      const allRiders = riders.every((e) => ready.has(e));
      if (allRiders !== hidden) { car.hideRest(allRiders); hidden = allRiders; }
      drawn = 0;
      for (const e of list) {
        if (!ready.has(e) || (e.row && !allRiders)) { const g = phoneOf.get(e.m); if (g) g.visible = false; continue; }
        let frame;
        if (e.row) frame = riderFrame(e.row);
        else {
          const p = route.at(lip + e.spot.u, e.spot.off);
          const feet = new T.Vector3(p.x, ground(p.x, p.z) + e.spot.kerb, p.z);
          // facing across the street, turned a little toward the crossing
          // (right of travel faces left across the street, and the other way)
          const side = Math.sign(e.spot.off), wh = p.heading - side * Math.PI / 2 + e.spot.turn;
          frame = { feet, wh };
        }
        const { pose: p, hold } = pose(e, frame, taxi, crowdW.film);
        const j = solvePose(e.m.d, p);
        draw(e, frame, j, p);
        placePhone(e, frame, j, hold, taxi);
        drawn++;
      }
      near.end(dt);
    },
    info: () => ({ riders: riders.length, bystanders: people.length, drawn, pegsHidden: hidden, phones: [...phoneOf.values()].filter((g) => g.visible).length, near: near.info() }),
  };
}
