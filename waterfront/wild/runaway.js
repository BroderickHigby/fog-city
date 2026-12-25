// The runaway cable car of California Street: what it does (runaway-brain.mjs) on the screen, in the ears and in the wallet.
import { streetChain } from '../cable-car/route.mjs';
import { createRunaway, lineOf } from './runaway-brain.mjs';
import { createRunawayBody } from './runaway-body.js';

/** From just below Powell Street down to Drumm Street, where the real line ends. */
export const STREET = Object.freeze({ name: 'California St', from: 'n25002000', to: 'n30049000', side: 1.6 });

export async function start(hands) {
  const { scene, floor, puffs, sound, kick, jolt, say, pay, near: things } = hands;
  const line = lineOf(streetChain(hands.roads, STREET.name, STREET.from, STREET.to).points.map((q) => (Array.isArray(q) ? q : [q.x, q.z])), STREET.side);
  const brain = createRunaway(line), s = brain.state, body = createRunawayBody();
  scene.add(body.root);
  sound.want('cable-bell', 'cable-squeal', 'trex-step');
  let near = Infinity, bell = 1, spark = 0, serial = 0, shown = 0, squeal = 0, at = line.at(s.s);
  body.frame(1 / 60, s, at, floor, null);
  const tell = (o) => say({ key: 'wild-runaway', ...o }), hear = (id, o = {}) => sound.play(id, { x: at.x, z: at.z, ear: hands.ear(), near: 22, far: 320, ...o });
  function on(e) {
    if (e.type === 'off') { hear('cable-squeal'); tell({ title: 'Runaway cable car!', line: 'Get beside it and pull the brake', tone: 'coral', priority: 2 }); }
    else if (e.type === 'kick') kick(e);
    else if (e.type === 'bump') { jolt(0.35); hear('trex-step', { gain: 0.6, rate: 1.8 }); }
    else if (e.type === 'hop') { hear('cable-bell', { gain: 1, rate: 1.15 }); if (e.who === 'player') tell({ title: 'It jumped over you!', tone: 'mint', priority: 2, ms: 1800 }); }
    else if (e.type === 'land') { body.land(); hear('trex-step', { gain: 0.8, rate: 1.3 }); for (let i = 0; i < 6; i++) puffs.add(at.x + Math.sin(i) * 2, body.at.y + 0.2, at.z + Math.cos(i) * 2, { r: 0.8, life: 0.7, tone: '#b8b2a6', vx: Math.sin(i) * 3, vz: Math.cos(i) * 3 }); }
    else if (e.type === 'caught') { hear('cable-squeal'); pay('runaway-' + ++serial, e.dollars); tell({ title: 'You stopped it! +$' + e.dollars, line: 'It jumped ' + e.hops + (e.hops === 1 ? ' time' : ' times'), tone: 'gold', priority: 2 }); }
    else if (e.type === 'over') { hear('cable-bell'); if (e.dollars) { pay('runaway-' + ++serial, e.dollars); tell({ title: 'So close! +$' + e.dollars, tone: 'mint', priority: 2 }); } }
  }
  return {
    frame(dt, p) {
      for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p, things)) on(e); left -= h; }
      at = line.at(s.s); near = p ? Math.hypot(p.x - at.x, p.z - at.z) : Infinity;
      if (dt <= 0) return;
      body.frame(dt, s, at, floor, p);
      const run = s.mode === 'run';
      bell -= dt; if (bell <= 0 && near < 320) { bell = run ? 1.1 : 6; hear('cable-bell', { gain: run ? 0.9 : 0.4 }); }
      squeal -= dt; if (run && squeal <= 0 && s.v > 12) { squeal = 2.6; hear('cable-squeal', { gain: 0.35, rate: 1.2 }); }
      // how much of the brake is pulled, said once at each third
      const third = Math.floor(s.grip * 3); if (run && third > shown && third < 3) tell({ title: ['', 'Got it... hold on!', 'Almost!'][third], tone: 'mint', priority: 2, ms: 1200 });
      shown = run ? third : 0;
      spark -= dt;
      if (run && s.up === 0 && spark <= 0) { spark = 0.05; const side = (Math.floor(s.t * 20) % 2) * 2 - 1, x = at.x - at.dx * 2.4 - at.dz * side * 0.55, z = at.z - at.dz * 2.4 + at.dx * side * 0.55; puffs.add(x, body.at.y + 0.15, z, { r: 0.16, life: 0.4, tone: s.t % 0.1 < 0.05 ? '#ffd27a' : '#ff9a3c', vx: -at.dx * 5 + side * at.dz * 2, vz: -at.dz * 5 - side * at.dx * 2, vy: 2.5, fall: 10, grow: 0.2, alpha: 1 }); }
    },
    near: () => near, brain,
    info: () => ({ mode: s.mode, x: +at.x.toFixed(1), z: +at.z.toFixed(1), s: +s.s.toFixed(0), v: +s.v.toFixed(1), up: +s.up.toFixed(2), grip: +s.grip.toFixed(2), hops: s.hops, near: +near.toFixed(1) }),
    probe: () => ({ x: at.x, y: body.at.y + 1.7, z: at.z, r: 2.6, feet: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ({ x: at.x + at.dx * a * 2.35 - at.dz * b * 0.53, z: at.z + at.dz * a * 2.35 + at.dx * b * 0.53, y: body.at.y - 0.1 + (a * Math.tan(body.root.rotation.x) * 2.35), down: s.up === 0 })) }),
    show(on) { body.root.visible = on; },
    dispose() { body.dispose(); },
  };
}
