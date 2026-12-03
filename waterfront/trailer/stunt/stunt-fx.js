// The stunt layer's sparks and dust (trailer only; stunt.mjs makes the events). Render time only.
//  - sparks: short hot streaks off the bumper and the floor where the floor and the bumper hit the road (event 'scrape'),
//    more on the hard car's floor strike; each is a closed-form function of shot time (the same frame at 60 and 120 fps);
//    drawn as thin ribbons stretched along their motion, white-yellow and above the bloom threshold at the head (landing
//    tunes, stunt verdict 1 note 3: "orange paper on the road");
//  - dust: puffs of the race's own smoke (race/tyre-smoke.mjs particles, race/tyre-smoke-view.js drawn) thrown up
//    where the wheels touch down hard and where the floor scrapes. Two looks: `wreck` (as stunt test 1, passed) and
//    `land` (verdict notes 1 and 2: one low soft puff at the tyre in the contact frame, half the amount, at wheel height).
// createStuntFx(scene, camera) -> { set(records), add(records), update(t), info() }
import * as T from 'three';
import { createSmoke, stepSmoke } from '../../race/tyre-smoke.mjs';
import { createSmokeView } from '../../race/tyre-smoke-view.js';
import { seeded } from '../wreck.mjs';

const G = 9.81;

/** The fx numbers: sparks a hit (by the speed into the stop), dust puffs a touch, the dust's look. */
export const STUNT_FX = Object.freeze({
  // (landing tunes: gone in 0.2 to 0.4 s; thrown back and up off the contact point; a streak `trail` s of its own motion
  // long, `width` m wide (at least `px` picture pixels at 2160 lines); head colour `hot` (linear, over the bloom threshold))
  // (a first pass: 260 a hit, fanned 3 m/s to the sides, mostly forward: a yellow carpet; now fewer, steeper, narrower)
  // (trailer notes, third time: "white flat flakes" (taxi-land f246-262): now thin lines stretched along the way they fly
  // (`trail` 0.07 s of their own motion: a spark at 8 m/s is a 0.56 m streak), 7 mm wide (at least 1.2 px at 2160 lines),
  // a yellow-orange head (red over green over blue, so it never clips to white), orange to red as it cools. Shared: the
  // landings and the wreck (wreck-sparks.mjs) both draw these)
  sparks: Object.freeze({ least: 2.2, per: 12, most: 70, life: Object.freeze([0.2, 0.4]), trail: 0.07, width: 0.007, px: 1.2,
    back: Object.freeze([0.55, 0.92]), up: Object.freeze([2.2, 5.2]), side: 1.4, hot: Object.freeze([9, 3.8, 0.55]), cool: Object.freeze([2.4, 0.45, 0.04]) }),
  // (landing test 1: 1.6 puffs a m/s, 2.2 to 3.6 m wide, filled the street like a drift's smoke: a landing's dust is a low,
  // short puff at the wheels that thins fast)
  dust: Object.freeze({ least: 4, per: 0.45, most: 5, life: Object.freeze([0.9, 1.8]), s0: Object.freeze([0.3, 0.55]), s1: Object.freeze([1.1, 2]), a0: 0.32, tint: '#9a9184' }),
  // (landings, verdict 1 notes 1 and 2: separate slanted streaks at first (small tall puffs, turned), a bank over the road
  // after four cars. Now: one or two puffs a touch, born whole and wide at the tyre (s0), low billow shapes only, upright,
  // hardly rising, a little bigger after (s1), gone in about a second: the wheels and the compression stay in view)
  land: Object.freeze({ least: 3, per: 0.2, most: 2, life: Object.freeze([0.75, 1.25]), s0: Object.freeze([0.6, 0.8]), s1: Object.freeze([1.0, 1.35]),
    aspect: Object.freeze([1.5, 1.9]), a0: 0.3, rise: 0.05, spread: 0.15, tint: '#9a9184' }),
});

/** Spark and dust records for a list of stunt events (pure; the fx draws them): { sparks: [...], puffs: [...] }. */
export function stuntParticles(events, { seed = 77, heading = (e) => e.heading ?? 0, speedOf = () => 30, dust = 'wreck' } = {}) {
  const rand = seeded(seed), S = STUNT_FX.sparks, D = dust === 'land' ? STUNT_FX.land : STUNT_FX.dust, landDust = dust === 'land';
  const sparks = [], puffs = [];
  for (const e of events) {
    const h = heading(e), fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h), v = speedOf(e);
    if (e.kind === 'scrape' && e.speed >= S.least) {
      const n = Math.min(S.most, Math.round(S.per * e.speed * (e.hard ? 2 : 1)));
      for (let k = 0; k < n; k++) {
        // (thrown back and up off the contact point: in the world they keep some of the car's speed, so seen from the car they
        // fly back; fanned a little to the sides)
        const along = v * (1 - (S.back[0] + rand() * (S.back[1] - S.back[0]))), side = (rand() - 0.5) * S.side, up = S.up[0] + rand() * (S.up[1] - S.up[0]);
        sparks.push({ t0: e.t + rand() * 0.05, p: [e.x + (rand() - 0.5) * 0.5, e.y + 0.06, e.z + (rand() - 0.5) * 0.5],
          v: [fx * along + rx * side, up, fz * along + rz * side], life: S.life[0] + rand() * (S.life[1] - S.life[0]) });
      }
    }
    if ((e.kind === 'touch' || e.kind === 'scrape') && e.speed >= D.least) {
      const n = Math.min(D.most, Math.round(D.per * e.speed * (e.kind === 'scrape' ? 1.5 : 1)));
      for (let k = 0; k < n; k++) {
        if (landDust) {
          // (one low soft puff at the tyre: born there in the contact frame, whole and wide, upright, slow)
          const out = (rand() - 0.5) * 2;
          puffs.push({ t0: e.t + rand() * 0.012, x: e.x + rx * out * D.spread + (rand() - 0.5) * D.spread, y: e.y, z: e.z + rz * out * D.spread + (rand() - 0.5) * D.spread,
            vx: fx * v * 0.08 * rand() + rx * out * 0.6, vz: fz * v * 0.08 * rand() + rz * out * 0.6, vy: 0.04 + rand() * 0.1,
            life: D.life[0] + rand() * (D.life[1] - D.life[0]), s0: D.s0[0] + rand() * (D.s0[1] - D.s0[0]), s1: D.s1[0] + rand() * (D.s1[1] - D.s1[0]),
            tau: 0.35 + rand() * 0.2, shape: rand() < 0.5 ? 0 : 1, flip: rand() < 0.5, aspect: D.aspect[0] + rand() * (D.aspect[1] - D.aspect[0]), rot: (rand() - 0.5) * 0.2, spin: (rand() - 0.5) * 0.15,
            dirx: -fx, dirz: -fz, up: D.rise, lift: 0.9, a0: D.a0 });
          continue;
        }
        const out = (rand() - 0.5) * 2;
        puffs.push({ t0: e.t + rand() * 0.06, x: e.x + rx * out * 0.6 + (rand() - 0.5) * 0.8, y: e.y, z: e.z + rz * out * 0.6 + (rand() - 0.5) * 0.8,
          vx: fx * v * 0.25 * rand() + rx * out * 2.5, vz: fz * v * 0.25 * rand() + rz * out * 2.5, vy: 0.2 + rand() * 0.6,
          life: D.life[0] + rand() * (D.life[1] - D.life[0]), s0: D.s0[0] + rand() * (D.s0[1] - D.s0[0]), s1: D.s1[0] + rand() * (D.s1[1] - D.s1[0]),
          tau: 0.25 + rand() * 0.3, shape: Math.floor(rand() * 4), flip: rand() < 0.5, aspect: 1 + rand() * 0.5, rot: rand() * 6.28, spin: (rand() - 0.5) * 0.8, dirx: -fx, dirz: -fz });
      }
    }
  }
  sparks.sort((a, b) => a.t0 - b.t0); puffs.sort((a, b) => a.t0 - b.t0);
  return { sparks, puffs };
}

export function createStuntFx(scene, camera) {
  let sparks = [], puffs = [], next = 0, lastT = null, cap = 0;
  const smoke = createSmoke(4242);
  const view = createSmokeView(scene, camera);
  const tint = new T.Color(STUNT_FX.dust.tint);
  const S = STUNT_FX.sparks;
  // (sparks: one ribbon of 4 corners a spark, head to tail, turned to face the camera; additive, unlit, over the bloom
  // threshold at the head; no depth write, so they glow over each other)
  let pos = new Float32Array(12), col = new Float32Array(12);
  const geo = new T.BufferGeometry();
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, side: T.DoubleSide });
  const ribbons = new T.Mesh(geo, mat);
  ribbons.frustumCulled = false; ribbons.name = 'trailer-stunt-sparks'; ribbons.renderOrder = 5;
  scene.add(ribbons);
  function size(n) {
    if (n <= cap) return;
    cap = Math.max(n, cap * 2, 64);
    pos = new Float32Array(cap * 12); col = new Float32Array(cap * 12);
    const idx = new Uint32Array(cap * 6);
    for (let k = 0; k < cap; k++) idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6);
    geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
    geo.setAttribute('color', new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage));
    geo.setIndex(new T.BufferAttribute(idx, 1));
  }
  const eye = new T.Vector3(), H = new T.Vector3(), Tl = new T.Vector3(), dir = new T.Vector3(), view2 = new T.Vector3(), side = new T.Vector3();
  let live = 0;
  const born = (q, t) => ({ kind: 'smoke', owner: 'stunt', x: q.x, z: q.z, floor: q.y, y: 0, vx: q.vx, vz: q.vz, vy: q.vy, age: Math.max(0, t - q.t0), life: q.life,
    s0: q.s0, s1: q.s1, tau: q.tau, a0: q.a0 ?? STUNT_FX.dust.a0, shape: q.shape, flip: q.flip, aspect: q.aspect, rot: q.rot, spin: q.spin, dirx: q.dirx, dirz: q.dirz,
    up: q.up ?? 0.12, lift: q.lift ?? 0.5, grow: 1, tint });
  return {
    /** The records (stuntParticles) the take will show. */
    set(records) {
      sparks = records.sparks; puffs = records.puffs; next = 0; lastT = null; smoke.list.length = 0;
      size(Math.max(1, sparks.length));
    },
    /** More records made during the take (the taxi's landing): none born yet are lost, the dust in the air stays. */
    add(records) {
      if (!records.sparks.length && !records.puffs.length) return;
      sparks = sparks.concat(records.sparks).sort((a, b) => a.t0 - b.t0);
      const done = puffs.slice(0, next), rest = puffs.slice(next).concat(records.puffs).sort((a, b) => a.t0 - b.t0);
      puffs = done.concat(rest);
      size(Math.max(1, sparks.length));
    },
    update(t) {
      // dust: puffs born up to t, the smoke stepped by the shot's own time (frame-stepped takes: the same at any rate)
      if (lastT === null || t < lastT) { lastT = t; smoke.list.length = 0; next = puffs.findIndex((p) => p.t0 >= t); if (next < 0) next = puffs.length; }
      const dt = t - lastT;
      if (dt > 0) stepSmoke(smoke, dt);
      while (next < puffs.length && puffs[next].t0 <= t) smoke.list.push(born(puffs[next++], t));
      lastT = t;
      view.update(smoke, null);
      // sparks: a ribbon from where it was `trail` s ago to where it is; white-yellow while hot, orange as it cools, then gone
      if (camera) camera.getWorldPosition(eye);
      const px = 2 * Math.tan(((camera?.fov ?? 40) * Math.PI) / 360) / 2160;
      let n = 0;
      for (const s of sparks) {
        if (s.t0 > t) break;
        const u = t - s.t0;
        if (u > s.life) continue;
        const at = (d, out) => out.set(s.p[0] + s.v[0] * d, Math.max(s.p[1] - 0.05, s.p[1] + s.v[1] * d - (G * d * d) / 2), s.p[2] + s.v[2] * d);
        at(u, H); at(Math.max(0, u - S.trail), Tl);
        const k = u / s.life, heat = 1 - k * k; // (hot most of its short life, then out fast)
        dir.subVectors(H, Tl);
        if (dir.lengthSq() < 1e-8) dir.set(0, 1e-3, 0);
        view2.subVectors(H, eye);
        const w = Math.max(S.width, S.px * px * view2.length()) / 2;
        side.crossVectors(dir, view2).normalize();
        const hr = S.hot[0] * heat + S.cool[0] * (1 - heat), hg = S.hot[1] * heat * heat + S.cool[1] * (1 - heat * heat), hb = S.hot[2] * heat * heat * heat + S.cool[2] * (1 - heat);
        const o = n * 12;
        pos[o] = H.x + side.x * w; pos[o + 1] = H.y + side.y * w; pos[o + 2] = H.z + side.z * w;
        pos[o + 3] = H.x - side.x * w; pos[o + 4] = H.y - side.y * w; pos[o + 5] = H.z - side.z * w;
        pos[o + 6] = Tl.x + side.x * w * 0.2; pos[o + 7] = Tl.y + side.y * w * 0.2; pos[o + 8] = Tl.z + side.z * w * 0.2;
        pos[o + 9] = Tl.x - side.x * w * 0.2; pos[o + 10] = Tl.y - side.y * w * 0.2; pos[o + 11] = Tl.z - side.z * w * 0.2;
        const fade = Math.min(1, (s.life - u) / 0.05);
        col.set([hr * fade, hg * fade, hb * fade, hr * fade, hg * fade, hb * fade], o);
        col.set([hr * 0.35 * fade, hg * 0.22 * fade, hb * 0.12 * fade, hr * 0.35 * fade, hg * 0.22 * fade, hb * 0.12 * fade], o + 6);
        n++;
      }
      live = n;
      geo.setDrawRange(0, n * 6);
      if (geo.attributes.position) { geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; }
    },
    info: () => ({ sparks: sparks.length, live, puffs: puffs.length, dust: smoke.list.length }),
  };
}
