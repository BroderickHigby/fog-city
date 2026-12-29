// Riders on the running boards of the cable car nearest the camera, as the game's skinned crowd bodies
// (park-life/near-bodies.js: public/models/crowd, Microsoft Rocketbox, posed from park-life/rig.mjs joints),
// each standing on the board and holding a grab pole with the hand toward the car. When a car flies over
// (react.mjs flyover) they look up at it and gasp: heads up and round after it, mouths open, the free hand up
// to the head or the mouth or up as a shield, a flinch at the knees. The pole hand stays on its pole.
// Within RIDERS_M of the camera (or `range`: a trailer take's detail, california-jump/detail.mjs), and only once every outfit has loaded; until then (and farther off) the
// cable car's own instanced riders stand there (cable-car/index.js hideBoard).
// `trigger` (optional): flyover() options for another car body (california-jump: the longer California car).
// The crowd moment (trailer preset only, R2): frame(dt, camera, bodies, crowd) with crowd { film, cheer, keep }:
// riders with a phone (PHONES) hold it up and take pictures of the taxi, the others watch; after the landing
// they cheer and rider `keep` goes on filming. Without `crowd` (every game) nothing here changes.
import * as T from 'three';
import { createNearBodies } from '../park-life/near-bodies.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { closeOn } from '../cable-car/real-riders.js';
import { flyover, restingReaction, stepReaction, reactionPose, stepCrowd, filmPose, cheerPose, flashAt } from './react.mjs';

export const RIDERS_M = 60;
/** Running-board riders, car frame (front of the car at -z): side, the pole's z, the rider's height (m). */
export const BOARD_RIDERS = Object.freeze([
  [1, -3.85, 1.78], [1, -2.63, 1.66], [1, -1.43, 1.74],
  [-1, -3.85, 1.7], [-1, -2.63, 1.82], [-1, -1.43, 1.62],
]);
/** Riders (BOARD_RIDERS index) with a phone in the crowd moment. */
export const PHONES = Object.freeze([0, 1, 3, 4, 5]);
const BOARD_Y = 0.485, BOARD_X = 1.42, POLE_X = 1.26, GRIP_Y = 1.86;

export function createBoardRiders(scene, cablecars, { range = RIDERS_M } = {}) {
  const near = createNearBodies(scene, BOARD_RIDERS.length);
  near.group.name = 'cable car board riders';
  const members = BOARD_RIDERS.map(([s, zp, h], i) => ({ s, zp, seed: 7919 * (i + 3) + 104729, kind: 'adult', d: bodyDims({ height: h, build: ((i * 37) % 7) / 3 - 1 }), tone: ((i * 0.618) % 1) }));
  const reactions = new Map(); // cable car id -> reaction state
  const last = new Map(); // body key -> { x, y, z, t }
  let shown = null, clock = 0, lastThreat = null, crowdW = { film: 0, cheer: 0 }, flashes = 0;
  // the phones: a dark slab with a lit screen on the rider's side and a flash on the back (made when first needed)
  let phones = null;
  function makePhones() {
    const body = new T.BoxGeometry(0.155, 0.075, 0.009), screen = new T.PlaneGeometry(0.142, 0.064);
    const dark = new T.MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.4 });
    const lit = new T.MeshBasicMaterial({ color: '#cfe3ff', toneMapped: false });
    const flash = new T.SpriteMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false });
    phones = BOARD_RIDERS.map(() => {
      const g = new T.Group(), b = new T.Mesh(body, dark), sc = new T.Mesh(screen, lit), f = new T.Sprite(flash);
      sc.position.z = -0.0051; sc.rotation.y = Math.PI; f.position.set(0.05, 0.02, 0.03); f.scale.setScalar(0.35);
      g.add(b, sc, f); g.visible = false; g.name = 'board rider phone'; near.group.add(g);
      return { g, f };
    });
  }
  const v1 = new T.Vector3();
  // A root-frame point of rider frame (feet, wh) in the world (the near body's anchor: rotation.y = -wh).
  const toWorld = (feet, wh, p, out) => { const c = Math.cos(-wh), s = Math.sin(-wh); return out.set(feet.x + p[0] * c + p[2] * s, feet.y + p[1], feet.z - p[0] * s + p[2] * c); };

  // The rider frame: feet on the board, facing out and forward; a world point in it ([x, y, z], root frame).
  function frameOf(id, m, heading) {
    const feet = cablecars.worldSpot(id, [m.s * BOARD_X, BOARD_Y, m.zp + 0.3]);
    const wh = heading + m.s * 0.75;
    const fx = Math.sin(wh), fz = -Math.cos(wh), rx = Math.cos(wh), rz = Math.sin(wh);
    const toLocal = (p) => { const dx = p.x - feet.x, dz = p.z - feet.z; return [dx * rx + dz * rz, p.y - feet.y, -(dx * fx + dz * fz)]; };
    return { feet, wh, toLocal };
  }

  return {
    group: near.group,
    /**
     * Each frame. camera: the camera (position); bodies: cars that may fly ({ key, x, y, z, grounded }).
     * Returns the cable car the riders are drawn on (id) or null.
     */
    frame(dt, camera, bodies, crowd = null, trigger = undefined) {
      clock += dt;
      crowdW = stepCrowd(crowdW, crowd, dt);
      const crowdOn = crowd || crowdW.film > 0.01 || crowdW.cheer > 0.01;
      if (crowdOn && !phones) makePhones();
      const taxi = bodies.find((b) => b?.key === 'taxi') ?? null;
      // velocities from the last frame
      const moving = bodies.filter(Boolean).map((b) => {
        const p = last.get(b.key);
        let v = p?.v ?? { vx: 0, vy: 0, vz: 0 };
        if (p && dt > 1e-4) v = { vx: (b.x - p.x) / dt, vy: (b.y - p.y) / dt, vz: (b.z - p.z) / dt };
        if (!p || dt > 1e-4) last.set(b.key, { x: b.x, y: b.y, z: b.z, v });
        return { ...b, ...v };
      });
      // every cable car's reaction (the far ones too: they turn their heads when drawn near again)
      let best = null;
      for (const c of cablecars.state.cars) {
        const p = cablecars.pose(c.id);
        if (!p) continue;
        const threat = dt > 0 ? flyover({ x: p.x, y: p.y, z: p.z, tx: p.tx, tz: p.tz }, moving, trigger) : null;
        if (threat) lastThreat = { id: c.id, eta: +threat.eta.toFixed(2), t: +clock.toFixed(2) };
        if (dt > 0) reactions.set(c.id, stepReaction(reactions.get(c.id), threat, dt));
        const d = Math.hypot(p.x - camera.position.x, p.y - camera.position.y, p.z - camera.position.z);
        if (d < range && (!best || d < best.d)) best = { id: c.id, p, d };
      }
      near.begin();
      const list = best ? members.map((m) => ({ m, dist: best.d })) : [];
      const ready = best ? near.choose(list) : new Set();
      const all = best && ready.size === members.length;
      if (shown !== null && (!all || shown !== best.id)) { cablecars.hideBoard(shown, false); shown = null; }
      if (all) {
        if (shown !== best.id) { cablecars.hideBoard(best.id, true); shown = best.id; }
        const st = reactions.get(best.id) ?? restingReaction();
        for (const e of list) {
          const m = e.m, { feet, wh, toLocal } = frameOf(best.id, m, best.p.heading);
          const grip = toLocal(cablecars.worldSpot(best.id, [m.s * POLE_X, GRIP_Y + (m.d.H - 1.72) * 0.6, m.zp]));
          const hold = m.s > 0 ? 'L' : 'R';
          // (the fingers round the pole, not beside it)
          const nudge = closeOn(near, m, 'wr' + hold, grip, { wx: feet.x, wy: feet.y, wz: feet.z, wh });
          grip[0] += nudge[0]; grip[2] += nudge[1];
          // (standing easy: weight back on the pole hand, a small sway with the car)
          const sway = Math.sin(clock * 1.3 + m.seed) * 0.02;
          const base = { hipY: m.d.hipY * 0.99, cLean: -m.s * 0.05 + sway, hTurn: -m.s * 0.25 * (m.tone - 0.5), ['hand' + hold]: grip, ['elbow' + hold]: { c: [m.s > 0 ? -1 : 1, -0.6, 0.2] } };
          const rel = st.look ? toLocal({ x: st.look[0], y: st.look[1], z: st.look[2] }) : null;
          let pose;
          if (crowdOn) {
            const k = members.indexOf(m), phone = PHONES.includes(k), keep = crowd?.keep === k || (!crowd && phones?.[k]?.keep);
            const at = taxi ? toLocal({ x: taxi.x, y: taxi.y + 0.8, z: taxi.z }) : rel;
            pose = filmPose(base, hold, at, crowdW.film, phone, m.d);
            pose = reactionPose(pose, hold, rel, st, m.tone, m.d);
            pose = cheerPose(pose, hold, at, crowdW.cheer, keep && phone, m.tone, m.d, clock + k);
            const j = solvePose(m.d, pose);
            const ph = phones[k], held = phone && (crowdW.film > 0.05 || (keep && crowdW.cheer > 0.05));
            ph.keep = keep;
            ph.g.visible = held;
            if (held) {
              const wr = hold === 'L' ? j.wrR : j.wrL, el = hold === 'L' ? j.elR : j.elL, l = Math.hypot(wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]) || 1;
              const grip = [wr[0] + (wr[0] - el[0]) / l * 0.07, wr[1] + (wr[1] - el[1]) / l * 0.07 + 0.02, wr[2] + (wr[2] - el[2]) / l * 0.07];
              toWorld(feet, wh, grip, ph.g.position);
              // (the back to the taxi, the screen to the rider's eyes)
              ph.g.lookAt(taxi ? v1.set(taxi.x, taxi.y + 0.8, taxi.z) : toWorld(feet, wh, [0, 3, -6], v1));
              const on = crowdW.film > 0.8 && !keep && flashAt(k, clock);
              if (on && !ph.f.visible) flashes++;
              ph.f.visible = on;
            }
            e.wx = feet.x; e.wy = feet.y; e.wz = feet.z; e.wh = wh; e.pose = pose;
            near.draw(e, j);
            continue;
          }
          pose = reactionPose(base, hold, rel, st, m.tone, m.d);
          e.wx = feet.x; e.wy = feet.y; e.wz = feet.z; e.wh = wh; e.pose = pose;
          near.draw(e, solvePose(m.d, pose));
        }
      }
      if (phones && (!crowdOn || !all)) for (const ph of phones) ph.g.visible = false;
      near.end(dt);
      return shown;
    },
    reaction(id) { return reactions.get(id) ?? restingReaction(); },
    info() { return { shown, lastThreat, reactions: Object.fromEntries([...reactions].filter(([, r]) => r.count > 0).map(([id, r]) => [id, { phase: r.phase, w: +r.w.toFixed(2), count: r.count }])), near: near.info(), crowd: { film: +crowdW.film.toFixed(2), cheer: +crowdW.cheer.toFixed(2), phones: phones ? phones.filter((p) => p.g.visible).length : 0, flashes } }; },
  };
}
