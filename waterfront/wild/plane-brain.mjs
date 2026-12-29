// What the old biplane over Crissy Field does (it was a real airfield a hundred years ago). Pure: no three.js, no clock,
// no Math.random.
//
//   circle   round over the field, with a loop now and then
//   dive     somebody drives along the field: it comes down over the car and ahead of it
//   drop     low over the road in front of the car it throws out parcels on parachutes, left and right. Drive through them
//   climb    up again with a loop, and back to its circle
// No parcel falls where somebody stands. line: runaway-brain.mjs lineOf() of the road along the field.

export const PLANE = Object.freeze({ home: { x: -6080, z: -1010 }, circle: 150, high: 52, cruise: 27,
  sees: 420, road: 16, low: 13, ahead: 58, parcels: 6, every: 1.5, fall: 1.9, lies: 9, wide: 3.4, across: 3.2,
  dive: 9, loop: 3.6, loopHigh: 34, rest: 30, reach: 2.9 });
export const PAY = Object.freeze({ parcel: 10, all: 60 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createPlane(line, { seed = 6 } = {}) {
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'circle', t: 0, x: PLANE.home.x + PLANE.circle, z: PLANE.home.z, high: PLANE.high, heading: 0, v: PLANE.cruise, bank: 0, pitch: 0, loop: 0, next: 6, a: 0, rest: 0, way: 1, sent: 0, caught: 0, landed: 0, wait: 0, side: 1, parcels: [] };
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; };

  /** Toward x, z at most v m/s; turns like a small plane, quicker when it is low and in a hurry. */
  function fly(dt, x, z, high, v, turn = 1.1) {
    const dx = x - s.x, dz = z - s.z, off = Math.hypot(dx, dz) > 0.5 ? wrap(Math.atan2(dx, -dz) - s.heading) : 0, w = clamp(off * 1.8, -turn, turn);
    s.heading += w * dt; s.v += clamp(v - s.v, -14 * dt, 14 * dt);
    s.bank += (clamp(w * s.v * 0.045, -1.1, 1.1) - s.bank) * (1 - Math.exp(-dt * 3));
    const up = clamp((high - s.high) * 0.8, -13, 11);
    s.pitch += (Math.atan2(up, Math.max(12, s.v)) - s.pitch) * (1 - Math.exp(-dt * 3));
    s.high += Math.tan(s.pitch) * Math.max(12, s.v) * dt;
    s.x += Math.sin(s.heading) * s.v * dt; s.z -= Math.cos(s.heading) * s.v * dt;
  }
  function looping(dt) { if (s.loop > 0) { s.loop = Math.min(1, s.loop + dt / PLANE.loop); if (s.loop >= 1) s.loop = 0; } }

  /** One step; p as in trex-brain.mjs; people(x, z): somebody on foot is there. */
  function step(dt, p, people = () => false) {
    events.length = 0;
    s.t += dt; s.rest = Math.max(0, s.rest - dt); looping(dt);
    const n = p ? line.nearest(p.x, p.z) : null, q = n && line.at(n.s), mine = Boolean(p?.free && p.car && n.off < PLANE.road);
    if (s.mode === 'circle') {
      s.a = Math.atan2(s.z - PLANE.home.z, s.x - PLANE.home.x) + 0.45;
      fly(dt, PLANE.home.x + Math.cos(s.a) * PLANE.circle, PLANE.home.z + Math.sin(s.a) * PLANE.circle, PLANE.high, PLANE.cruise);
      s.next -= dt; if (s.next <= 0 && !s.loop) { s.next = 11 + rand() * 6; s.loop = 0.001; say('loop'); }
      const way = q && Math.sin(p.heading) * q.dx - Math.cos(p.heading) * q.dz < 0 ? -1 : 1, left = n ? (way > 0 ? line.length - n.s : n.s) : 0;
      if (mine && !s.loop && s.rest <= 0 && left > 170 && Math.hypot(p.x - s.x, p.z - s.z) < PLANE.sees) { s.way = way; s.sent = s.caught = s.landed = 0; enter('dive'); say('dive'); }
    } else if (s.mode === 'dive' || s.mode === 'drop') {
      const at = n ? n.s + s.way * PLANE.ahead : 0, end = at < 25 || at > line.length - 25;
      if (!mine || end) { away(); return parcels(dt, p); }
      // over the road ahead of the car, as quick as the car goes
      const t = line.at(clamp(at + s.way * 22, 0, line.length)), here = line.at(at), gap = ((here.x - s.x) * here.dx + (here.z - s.z) * here.dz) * s.way, d = Math.hypot(here.x - s.x, here.z - s.z);
      const far = d > 90;
      fly(dt, far ? here.x : t.x, far ? here.z : t.z, PLANE.low + (far ? 16 : 0), far ? 44 : clamp(p.speed + gap * 0.8, 7, 44), far ? 1.8 : 2.4);
      if (s.mode === 'dive') { if ((d < 30 && Math.abs(wrap(Math.atan2(here.dx * s.way, -here.dz * s.way) - s.heading)) < 0.7) || s.t > PLANE.dive * 2) { if (d < 30) { enter('drop'); s.wait = 0.2; } else away(); } } else {
        s.wait -= dt;
        if (s.sent >= PLANE.parcels) away();
        else if (s.wait <= 0) {
          // (to the road under the plane, in one of the two lanes)
          const m = line.nearest(s.x + Math.sin(s.heading) * 6, s.z - Math.cos(s.heading) * 6), g = line.at(m.s);
          s.side = -s.side; const x = g.x - g.dz * s.side * PLANE.across * 0.5, z = g.z + g.dx * s.side * PLANE.across * 0.5;
          if (people(x, z)) s.wait = 0.4;
          else { s.wait = PLANE.every; s.sent++; s.parcels.push({ id: s.sent, t: 0, from: { x: s.x, z: s.z, high: s.high - 1.5 }, x, z, state: 'falls' }); say('parcel'); }
        }
      }
    } else { // climb
      const a = s.heading; fly(dt, s.x + Math.sin(a) * 60 + (PLANE.home.x - s.x) * 0.25, s.z - Math.cos(a) * 60 + (PLANE.home.z - s.z) * 0.25, PLANE.high, 34, 0.8);
      if (s.t > 2.6 && !s.loop && !s.did) { s.did = true; s.loop = 0.001; say('loop'); }
      if (s.t > 7) { s.did = false; enter('circle'); s.next = 9; }
    }
    return parcels(dt, p);
  }
  function away() { s.rest = PLANE.rest; s.did = false; enter('climb'); say('climb'); }
  function parcels(dt, p) {
    for (const b of s.parcels) {
      b.t += dt;
      if (b.state === 'falls' && b.t >= PLANE.fall) { b.state = 'lies'; b.t = 0; }
      const low = b.state === 'lies' || b.t > PLANE.fall * 0.75;
      if (b.state !== 'gone' && low && p?.car && p.free && Math.hypot(p.x - b.x, p.z - b.z) < PLANE.reach) {
        b.state = 'gone'; s.caught++;
        const all = s.caught === PLANE.parcels; say('caught', { x: b.x, z: b.z, count: s.caught, all, dollars: PAY.parcel + (all ? PAY.all : 0) });
      } else if (b.state === 'lies' && b.t > PLANE.lies) b.state = 'gone';
    }
    if (s.parcels.some((b) => b.state === 'gone')) s.parcels = s.parcels.filter((b) => b.state !== 'gone');
    return events;
  }
  return { state: s, step, line };
}
/** How high a loop carries it (m), and how far over it has turned (rad), k from 0 to 1. */
export const loopPose = (k) => ({ up: (1 - Math.cos(k * Math.PI * 2)) * 0.5 * PLANE.loopHigh, turn: k * Math.PI * 2 });
