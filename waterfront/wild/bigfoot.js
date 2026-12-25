// Bigfoot in the Presidio: what he does (bigfoot-brain.mjs) on the screen, in the ears and in the wallet.
import { loadAnimal } from './animal.js';
import { streetChain } from '../cable-car/route.mjs';
import { lineOf } from './runaway-brain.mjs';
import { createBigfoot } from './bigfoot-brain.mjs';
import { createBigfootBody } from './bigfoot-body.js';
import model from './models/bigfoot.glb?url';
import fur from './models/fur.webp?url';

/** His road: Washington Boulevard through the Presidio's woods. */
export const ROAD = Object.freeze({ name: 'Washington Blvd', from: 'n51367000', to: 'n51363000' });
const LEAVES = ['#6f7f35', '#8a6a34', '#4f6a2c'];

export const start = async (hands) => begin(hands, lineOf(streetChain(hands.roads, ROAD.name, ROAD.from, ROAD.to).points));

/** Bigfoot along any street (lineOf): also for his other haunts (waterfront/silly). mark: his name on the notes and in the wallet. */
export async function begin(hands, line, { mark = 'bigfoot', seed = 9 } = {}) {
  const { scene, floor, puffs, sound, jolt, say, pay, blocked, near: things } = hands;
  const animal = await loadAnimal(model, fur, { bump: 1 });
  let brain = createBigfoot(line, { seed }), s = brain.state;
  const body = createBigfootBody(animal, floor);
  scene.add(animal.root); animal.root.visible = false;
  sound.want('big-howl', 'big-drum', 'camera-click', 'trex-step');
  let near = Infinity, serial = 0, shown = true, drum = 0;
  const seen = () => s.mode !== 'away', tell = (o) => say({ key: 'wild-' + mark, ...o }), hear = (id, o = {}) => sound.play(id, { x: s.x, z: s.z, ear: hands.ear(), near: 18, far: 220, ...o });
  function leaves(n) { for (let i = 0; i < n; i++) { const a = i * 2.4, k = 0.4 + 0.6 * ((i * 0.618) % 1); puffs.add(s.x + Math.sin(a) * k, floor(s.x, s.z) + 0.4 + 1.6 * ((i * 0.37) % 1), s.z + Math.cos(a) * k, { r: 0.28 + 0.3 * k, life: 1.1, tone: LEAVES[i % 3], vx: Math.sin(a) * 3 * k, vz: Math.cos(a) * 3 * k, vy: 2.2 * k, fall: 3, alpha: 0.8, grow: 0.7 }); } }
  function on(e) {
    if (e.type === 'peek') { leaves(8); if (e.first) hear('big-howl', { gain: 0.8, near: 40 }); }
    else if (e.type === 'cross') { hear('big-howl', { gain: 0.9, rate: 1.2 }); if (s.round === 0) tell({ title: 'Was that... Bigfoot?', line: 'Get close for a picture', tone: 'coral', priority: 2 }); }
    else if (e.type === 'photo') { hear('camera-click', { gain: 1, near: 60 }); pay(mark + '-' + ++serial, e.dollars); tell({ title: 'Picture of Bigfoot! +$' + e.dollars, line: ['', 'A little blurry', 'Still blurry', 'Of course it is blurry'][e.shots] ?? '', tone: 'gold', priority: 2 }); }
    else if (e.type === 'ride') { jolt(0.5); hear('trex-step', { gain: 0.7, rate: 1.6 }); tell({ title: 'He is on your car!', tone: 'coral', priority: 2 }); }
    else if (e.type === 'off') { pay(mark + '-' + ++serial, e.dollars); hear('big-howl', { rate: 1.3 }); tell({ title: 'Bigfoot liked the ride! +$' + e.dollars, tone: 'gold', priority: 2 }); }
    else if (e.type === 'gone') leaves(16);
  }
  return {
    frame(dt, p) {
      for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p, { blocked, near: things })) on(e); left -= h; }
      near = p && seen() ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
      animal.root.visible = shown && seen();
      if (dt <= 0 || !seen()) return;
      body.frame(dt, s, { look: p, onStep: (f, k) => { if (k > 0.3) puffs.add(f.x, f.y + 0.1, f.z, { r: 0.35, life: 0.6, tone: '#8d8060', vy: 0.6, alpha: 0.4 }); } });
      if (s.mode === 'ride') { drum -= dt; if (drum <= 0) { drum = 0.42; hear('big-drum', { gain: 0.7 }); } }
    },
    near: () => near, get brain() { return brain; },
    /** Another street, while nobody sees him. */
    move(to, seed) { if (seen()) return false; brain = createBigfoot(to, { seed }); s = brain.state; return true; },
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), off: +s.off.toFixed(1), v: +s.speed.toFixed(1), up: +s.up.toFixed(2), round: s.round, shots: s.shots, near: +near.toFixed(1) }),
    probe: () => (seen() ? { x: s.x, y: animal.root.position.y + 1.9, z: s.z, r: 1.9, feet: s.up > 0 || s.mode === 'ride' ? [] : body.feet() } : { x: s.x, y: -500, z: s.z, r: 0.01, feet: [], flies: true }),
    show(on) { shown = on; animal.root.visible = on && seen(); },
    dispose() { animal.dispose(); },
  };
}
