// The taxi's own jump under the stunt layer (stunt verdict 1: "in S08-tight-v1 the cab stays level and rigid for the
// full flight and lands without compression"). Trailer only (california-jump/index.js, &stunt=1). Pure: no three.js.
//
// The taxi is the game's car (its own step, its own air time over the cable car: that stays). This draws its body on
// top of that path, online, frame by frame:
//  - road: nothing (the game's own drawing);
//  - air: the game's height; the nose drops from its pitch at take-off so that the car meets the road `land` degrees
//    nose down (the landing is foreseen each frame by the ballistic path over the ground); the wheels go to full droop
//    in 0.08 s; a little roll and yaw;
//  - landing: from the frame a corner's tyre (at full droop) meets the road, the half car of stunt.mjs (four corner
//    springs, bump stops, the floor) takes over from the game's height: front wheels first, the springs to the stops,
//    one or two bounces, each smaller; touch, floor and scrape events (dust, sparks, the camera shake).
// createTaxiStunt({ ground }) -> { update(t, car) -> state | null, events(), landing(), info() }

import { STUNT_LAYER } from './stunt.mjs';

const G = 9.81, DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** The taxi's stunt: degrees nose down against the road at the touch, roll and yaw it picks up in the air (deg), the
 *  share of a dead floor hit the tyres give back and of the stops' force (a heavier landing than the field's: 4 m
 *  of air; less back, so the bounces stay small). */
export const TAXI_STUNT = Object.freeze({ land: 5, roll: 1.8, yaw: -1.5, droopIn: 0.08, airFrom: 0.25, floorBack: 0.3, stopBack: 0.45, zeta: 0.2, sparkAt: 4 });

export function createTaxiStunt({ ground, stunt = TAXI_STUNT, layer = STUNT_LAYER } = {}) {
  const P = { ...layer, floorBack: stunt.floorBack, stopBack: stunt.stopBack, zeta: stunt.zeta };
  const w = 2 * Math.PI * P.hz;
  const k = (w * w) / 4, c = (2 * P.zeta * w) / 4, d0 = G / (w * w);
  const ks = k * P.stop, cs = 2 * P.stopDamp * Math.sqrt(ks);
  let phase = 'road', tA = null, tL = null, tTouch = null, pitch0 = 0, pitchL = 0, last = null, lastPitch = 0;
  // the half car after the touch
  let h = 0, vy = 0, pitch = 0, wp = 0, roll = 0, wr = 0, yawNow = 0, lastFloor = -1;
  const prevC = [0, 0, 0, 0], prevG = [0, 0, 0, 0], onGround = [false, false, false, false], scraping = [false, false, false, false];
  const events = [];
  let fresh = [];

  const corner = (p, [cx, cz]) => {
    const rx = Math.cos(p.heading), rz = Math.sin(p.heading), bx = -Math.sin(p.heading), bz = Math.cos(p.heading);
    return { x: p.x + rx * cx + bx * cz, z: p.z + rz * cx + bz * cz };
  };
  const grounds = (p) => P.corners.map((cn) => { const q = corner(p, cn); return ground(q.x, q.z); });
  const roadPitch = (g) => Math.atan2((g[0] + g[1] - g[2] - g[3]) / 2, 2.66);
  /** Seconds to the touch from car state c (the ballistic path of its centre over the road). */
  function foresee(c) {
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), v = c.speed ?? 0, vy0 = c.vy ?? 0;
    for (let s = 1 / 120; s < 4; s += 1 / 120) {
      const x = c.x + fx * v * s, z = c.z + fz * v * s, y = c.y + vy0 * s - (G * s * s) / 2;
      if (y <= ground(x, z)) return { s, x, z };
    }
    return null;
  }
  const ev = (t, kind, i, p, g, speed, extra = {}) => { const q = corner(p, P.corners[i]); const e = { t, kind, corner: i, x: q.x, y: g, z: q.z, heading: p.heading, speed: +speed.toFixed(2), ...extra }; events.push(e); fresh.push(e); };

  /** One step of the half car (as stunt.mjs integrate) over the road under pose p. */
  function step(t, dt, p) {
    const g = grounds(p);
    let fy = 0, mp = 0, mr = 0;
    const comp = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const [cx, cz] = P.corners[i];
      const yc = h - cz * Math.sin(pitch) + cx * Math.sin(roll);
      const cmp = g[i] - yc;
      comp[i] = cmp;
      const rate = (cmp - prevC[i]) / dt;
      prevC[i] = cmp;
      if (cmp <= -P.droop) { onGround[i] = false; continue; }
      if (!onGround[i]) { onGround[i] = true; if (rate > P.touch) ev(t, 'touch', i, p, g[i], rate); }
      let f = k * (d0 + cmp) + c * rate * (rate < 0 ? P.rebound : 1);
      if (cmp > P.bump) {
        f += rate > 0 ? ks * (cmp - P.bump) + cs * rate : P.stopBack * ks * (cmp - P.bump);
        if (rate > P.spark && t - lastFloor > 0.05) {
          lastFloor = t; ev(t, 'floor', i, p, g[i], rate);
          // (a front corner into the stops this hard: the front bumper and the floor kiss the road, sparks)
          if (i < 2 && rate > stunt.sparkAt && !scraping[i]) { scraping[i] = true; ev(t, 'scrape', i, p, g[i], rate, { hard: true }); }
        }
        if (cmp > P.floor) { if (!scraping[i]) { scraping[i] = true; ev(t, 'scrape', i, p, g[i], Math.max(rate, P.spark + 0.5), { hard: true }); } }
      } else scraping[i] = false;
      f = Math.max(0, f);
      fy += f; mp += -cz * f; mr += cx * f;
    }
    vy += (fy - G) * dt; h += vy * dt;
    wp += (mp / (P.pitchR * P.pitchR)) * dt * Math.cos(pitch); pitch += wp * dt;
    wr += (mr / (P.rollR * P.rollR)) * dt * Math.cos(roll); roll += wr * dt;
    for (let i = 0; i < 4; i++) {
      const [cx, cz] = P.corners[i];
      const over = comp[i] - (P.floor + 0.04);
      if (over > 0) {
        const vc = vy - cz * Math.cos(pitch) * wp + cx * Math.cos(roll) * wr, vg = (g[i] - prevG[i]) / dt, close = vg - vc;
        if (close > 0) {
          const inv = 1 + (cz * cz) / (P.pitchR * P.pitchR) + (cx * cx) / (P.rollR * P.rollR), j = (close * (1 + P.floorBack)) / inv;
          vy += j; wp += (-cz * j) / (P.pitchR * P.pitchR); wr += (cx * j) / (P.rollR * P.rollR);
        }
        h += over * 0.5;
      }
      prevG[i] = g[i];
    }
    return comp;
  }

  return {
    /**
     * The drawn state at shot time t for the game's (drawn) car c { x, y, z, heading, pitch, speed, vy, grounded }, or null
     * on the road before the jump. State: { y, pitch, roll, yaw, wheels: [4], air } (as stunt.mjs stuntAt).
     */
    update(t, car) {
      fresh = [];
      if (phase === 'road') {
        const g = grounds(car), over = car.y - (g[0] + g[1] + g[2] + g[3]) / 4;
        if (car.grounded !== false || over < stunt.airFrom) { last = { t, car }; return null; }
        phase = 'air'; tA = t; pitch0 = car.pitch ?? roadPitch(g); lastPitch = pitch0;
        events.push({ t, kind: 'off', x: car.x, y: car.y, z: car.z, speed: 0 });
      }
      if (phase === 'air') {
        const f = foresee(car);
        if (f) { tL = t + f.s; pitchL = roadPitch(grounds({ x: f.x, z: f.z, heading: car.heading })) - stunt.land * DEG; }
        const s = tL ? clamp((t - tA) / Math.max(0.3, tL - tA), 0, 1) : 0;
        const p = pitch0 + (pitchL - pitch0) * (0.5 * s + 0.5 * smooth(s));
        const r = stunt.roll * DEG * smooth(s), yw = stunt.yaw * DEG * smooth(s);
        const droop = -P.droop * clamp((t - tA) / stunt.droopIn, 0, 1);
        const g = grounds(car);
        const touch = P.corners.some(([cx, cz], i) => g[i] - (car.y - cz * Math.sin(p) + cx * Math.sin(r)) > -P.droop) && t - tA > 0.3;
        const dtF = last ? t - last.t : 1 / 120;
        if (!touch) {
          const wp0 = dtF > 0 ? (p - lastPitch) / dtF : 0;
          lastPitch = p; last = { t, car, wp: wp0, roll: r, yaw: yw };
          return { y: car.y, pitch: p, roll: r, yaw: yw, wheels: [droop, droop, droop, droop], air: true };
        }
        // the touch: the half car takes over from the game's height (its fall speed, the attitude the air gave)
        phase = 'land'; tTouch = t;
        h = car.y; vy = car.vy ?? 0; pitch = p; wp = last?.wp ?? 0; roll = r; wr = 0; yawNow = yw;
        for (let i = 0; i < 4; i++) { const [cx, cz] = P.corners[i]; prevC[i] = g[i] - (h - cz * Math.sin(pitch) + cx * Math.sin(roll)); prevG[i] = g[i]; onGround[i] = false; }
        last = { t, car };
      }
      // landing: the half car, in steps of at most 1/240 s, the way along the road from the game's car
      const t0 = last.t, a = last.car, span = t - t0;
      const n = Math.max(1, Math.ceil(span / P.step - 1e-6));
      let comp = prevC.slice();
      for (let i = 1; i <= n && span > 0; i++) {
        const q = i / n, tt = t0 + span * q;
        const dh = Math.atan2(Math.sin(car.heading - a.heading), Math.cos(car.heading - a.heading));
        comp = step(tt, span / n, { x: a.x + (car.x - a.x) * q, z: a.z + (car.z - a.z) * q, heading: a.heading + dh * q });
      }
      last = { t, car };
      // (the yaw the air gave is steered back over 0.65 s, as the field's)
      const u = t - tTouch, yaw = yawNow * (1 - smooth(u / 0.65)) - yawNow * 0.18 * Math.sin(Math.min(1, u / 0.65) * Math.PI);
      const wheels = comp.map((cm, i) => (onGround[i] ? clamp(cm, -P.droop, P.bump) : -P.droop));
      return { y: h, pitch, roll, yaw, wheels, air: !onGround.some(Boolean) };
    },
    /** Events made by the last update (for the dust and sparks). */
    fresh: () => fresh,
    events: () => events,
    /** The touch: { t, speed } (the hardest touch in its first 0.15 s) or null. */
    landing: () => (tTouch === null ? null : { t: tTouch, speed: Math.max(0, ...events.filter((e) => e.kind === 'touch' && e.t < tTouch + 0.15).map((e) => e.speed)) }),
    info: () => ({ phase, off: tA, foreseen: tL === null ? null : +tL.toFixed(3), touch: tTouch, landPitch: tTouch === null ? null : +(pitchL / DEG).toFixed(1),
      events: events.map((e) => `${e.kind}${e.corner ?? ''}@${e.t.toFixed(3)}:${e.speed}`).slice(0, 24) }),
  };
}
