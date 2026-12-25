// The giant whale under the Golden Gate Bridge: what it does (whale-brain.mjs) on the screen, in the ears, in the wallet.
import { loadAnimal } from './animal.js';
import { createWhale, WHALE } from './whale-brain.mjs';
import { createWave, createWhaleBody } from './whale-body.js';
import model from './models/whale.glb?url';
import scales from './models/scales.webp?url';

const FOAM = '#eef6f6', SEA = '#8fc3cc';

export async function start(hands) {
  const { scene, floor, puffs, sound, kick, jolt, say, pay } = hands;
  const animal = await loadAnimal(model, scales, { bump: 0.12 });
  const brain = createWhale(), s = brain.state, body = createWhaleBody(animal), wave = createWave(scene, floor);
  scene.add(animal.root);
  sound.want('whale-song', 'whale-blow', 'sea-splash');
  let near = Infinity, serial = 0, foam = 0, last = null;
  const tell = (o) => say({ key: 'wild-whale', ...o }), hear = (id, o = {}) => sound.play(id, { x: s.x, z: s.z, ear: hands.ear(), near: 60, far: 700, ...o });
  function ring(x, z, size, count, up) { for (let i = 0; i < count; i++) { const a = i * 2.4, k = 0.5 + 0.5 * ((i * 0.618) % 1); puffs.add(x + Math.sin(a) * size * 0.35, 0.5, z + Math.cos(a) * size * 0.35, { r: size * (0.16 + 0.16 * k), life: 1.4 + 0.8 * k, tone: i % 3 ? FOAM : SEA, vx: Math.sin(a) * size * 0.7 * k, vz: Math.cos(a) * size * 0.7 * k, vy: up * (0.5 + 0.5 * k), fall: 10, alpha: 0.75 }); } }
  function on(e) {
    if (e.type === 'blow') { const h = body.hole(); for (let i = 0; i < 9; i++) puffs.add(h.x, 2 + i * 0.4, h.z, { r: 0.8 + i * 0.16, life: 1.5, tone: FOAM, vx: Math.sin(i * 2.4) * 1.2, vz: Math.cos(i * 2.4) * 1.2, vy: 13 - i * 0.9, fall: 8, alpha: 0.55 }); hear('whale-blow', { gain: 0.8 }); }
    else if (e.type === 'rise') { hear('whale-song', { gain: 1 }); tell({ title: 'Something is under the water!', line: e.far ? 'Here it comes' : 'Ride the wave, or outrun it', tone: 'coral', priority: 2 }); }
    else if (e.type === 'out') { ring(s.x, s.z, 13, 22, 16); hear('sea-splash', { gain: 0.9, rate: 0.9 }); if (e.home) hear('whale-song', { gain: 0.5 }); }
    else if (e.type === 'splash') { ring(s.x, s.z, 20, 40, 21); hear('sea-splash', { gain: 1, rate: 0.55 }); if (near < 160) jolt(0.7); }
    else if (e.type === 'kick') { kick(e); jolt(0.6); }
    else if (e.type === 'surf') { hear('sea-splash', { gain: 0.9, rate: 1.1, near: 90 }); pay('whale-' + ++serial, e.dollars); tell({ title: 'You surfed a whale wave! +$' + e.dollars, tone: 'gold', priority: 2 }); }
    else if (e.type === 'dry') { pay('whale-' + ++serial, e.dollars); tell({ title: 'Still dry! +$' + e.dollars, tone: 'mint', priority: 2 }); }
    else if (e.type === 'bye') { hear('whale-song', { gain: 0.9, rate: 0.85 }); tell({ title: 'It waves goodbye', tone: 'mint', priority: 1 }); }
  }
  return {
    frame(dt, p) {
      for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p, hands.people)) on(e); left -= h; }
      near = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
      if (dt <= 0) return;
      body.frame(dt, s); wave.frame(s.wave, WHALE.reach);
      foam -= dt;
      if (foam > 0) return;
      foam = 0.09;
      const a = (s.t * 31) % 6.283, c = Math.sin(s.heading), d = -Math.cos(s.heading), l = ((s.t * 7.7) % 1) * 16 - 8;
      if (s.mode === 'rise') puffs.add(s.x + Math.sin(a) * 6, 0.3, s.z + Math.cos(a) * 6, { r: 1.5, life: 0.9, tone: FOAM, vy: 1.4, alpha: 0.6 });
      else if (s.mode !== 'leap') { if (s.y > -1 || s.mode === 'bye') puffs.add(s.x + c * l, 0.3, s.z + d * l, { r: 1.7, life: 1.2, tone: FOAM, vy: 0.5, alpha: 0.4 }); }
      // water runs off it in the air
      else if (s.y > 2) puffs.add(s.x + Math.sin(a) * 3, s.y - 2, s.z + Math.cos(a) * 3, { r: 1.1, life: 1, tone: FOAM, vy: -1, fall: 9, alpha: 0.6 });
      // and the wave's lip breaks beside the car
      const w = s.wave; last = w;
      if (w && p) { const g = Math.atan2(p.x - w.x, p.z - w.z); for (let i = -2; i <= 2; i++) { const x = w.x + Math.sin(g + i * 0.07) * w.r, z = w.z + Math.cos(g + i * 0.07) * w.r; puffs.add(x, Math.max(0, floor(x, z)) + 2.2 * (1 - w.r / WHALE.reach) + 0.4, z, { r: 1, life: 0.6, tone: FOAM, vy: 2, fall: 7, alpha: 0.6 }); } }
    },
    near: () => near, brain,
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), y: +s.y.toFixed(1), round: s.round, wave: last ? +last.r.toFixed(0) : null, earned: s.earned, near: +near.toFixed(1) }),
    probe: () => ({ x: s.x, y: Math.max(0.5, s.y), z: s.z, r: s.mode === 'leap' ? 11 : 6, feet: [], flies: true }),
    show(on) { animal.root.visible = on; if (!on) wave.mesh.visible = false; },
    dispose() { animal.dispose(); wave.dispose(); },
  };
}
