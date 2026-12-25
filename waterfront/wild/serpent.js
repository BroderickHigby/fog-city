// The sea monster off Ocean Beach: what it does (serpent-brain.mjs) on the screen, in the ears and in the wallet.
import * as T from 'three';
import { loadAnimal } from './animal.js';
import { createSerpent, SEA } from './serpent-brain.mjs';
import { BIG, createSerpentBody } from './serpent-body.js';
import model from './models/serpent.glb?url';
import scales from './models/scales.webp?url';

const FOAM = '#e9f3f4', WATER = '#8fc3cc';

export async function start(hands) {
  const { scene, floor, puffs, sound, kick, jolt, say, pay } = hands;
  const animal = await loadAnimal(model, scales, { bump: 0.5 });
  const brain = createSerpent({ z: Math.max(SEA.north, Math.min(SEA.south, hands.ear().z)) }), s = brain.state, body = createSerpentBody(animal, floor);
  scene.add(animal.root);
  sound.want('sea-roar', 'sea-gulp', 'sea-splash', 'trex-snap');
  const shots = [], mouth = new T.Vector3();
  let roar = 0, roarT = 9, serial = 0, near = Infinity, foam = 0, drip = 0;
  const tell = (o) => say({ key: 'wild-serpent', ...o });
  const hear = (id, x, z, o = {}) => sound.play(id, { x, z, ear: hands.ear(), near: 60, far: 900, ...o });

  function burst(x, y, z, size, count) {
    for (let i = 0; i < count; i++) { const a = i * 2.4 + x, k = 0.5 + 0.5 * ((i * 0.618) % 1); puffs.add(x + Math.sin(a) * size * 0.3, y + 0.5, z + Math.cos(a) * size * 0.3, { r: size * (0.16 + 0.14 * k), life: 1.1 + 0.5 * k, tone: i % 3 ? FOAM : WATER, vx: Math.sin(a) * size * 0.9 * k, vz: Math.cos(a) * size * 0.9 * k, vy: size * (0.8 + 0.9 * k), fall: 11, alpha: 0.75 }); }
  }
  function on(e) {
    if (e.type === 'rise') { burst(s.x, 0, s.z, 12, 18); hear('sea-splash', s.x, s.z, { gain: 1, rate: 0.7 }); tell({ title: 'Sea monster!', line: 'It wants to play. Dodge the water!', tone: 'coral', priority: 2 }); }
    else if (e.type === 'roar') { roarT = 0; hear('sea-roar', s.x, s.z, { gain: 1 }); }
    else if (e.type === 'wind' || e.type === 'coil') hear('sea-gulp', s.x, s.z, { gain: 1 });
    else if (e.type === 'spit') { body.mouth(mouth); shots.push({ t: 0, from: mouth.clone(), to: new T.Vector3(e.to.x, floor(e.to.x, e.to.z), e.to.z), trail: 0 }); s.spat = 0.5; hear('trex-snap', s.x, s.z, { gain: 0.8, rate: 0.6 }); }
    else if (e.type === 'land') { burst(e.x, floor(e.x, e.z), e.z, e.hit ? 6 : 5, 16); hear('sea-splash', e.x, e.z, { gain: 0.9, near: 25 }); if (e.hit) tell({ title: 'Splash!', line: 'It got you', tone: 'coral', priority: 2 }); }
    else if (e.type === 'kick') { kick(e); jolt(0.9); }
    else if (e.type === 'thud') { burst(e.x, floor(e.x, e.z), e.z, 4, 10); hear('trex-step', e.x, e.z, { gain: 1, near: 40 }); jolt(0.6); }
    else if (e.type === 'dodge' && e.close) tell({ title: 'Dodged! +$15', tone: 'mint', priority: 1, ms: 1500 });
    else if (e.type === 'missed') tell({ title: 'It missed! Ram its head!', tone: 'mint', priority: 2, ms: 2000 });
    else if (e.type === 'rammed') { roarT = 0; hear('sea-roar', s.x, s.z, { rate: 1.4 }); tell({ title: 'You bopped the sea monster!', line: '+$100', tone: 'gold', priority: 2 }); }
    else if (e.type === 'dive') { burst(s.x, 0, s.z, 12, 18); hear('sea-splash', s.x, s.z, { rate: 0.6 }); if (e.dollars > 0) { pay('serpent-' + ++serial, e.dollars); tell({ title: 'It dives! +$' + e.dollars, line: e.dodges + (e.dodges === 1 ? ' dodge' : ' dodges'), tone: 'gold', priority: 2 }); } }
  }
  function frame(dt, p) {
    near = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
    for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p, hands.people)) on(e); left -= h; }
    if (dt <= 0) return;
    s.spat = Math.max(0, (s.spat ?? 0) - dt); roarT += dt;
    const open = roarT < 2.4 ? Math.min(1, roarT * 5) * Math.min(1, (2.4 - roarT) * 1.5) : 0;
    roar += (open - roar) * (1 - Math.exp(-dt * 15));
    body.frame(dt, s, { look: p, roar });
    // white water where the neck and the humps come out of the sea
    foam -= dt;
    if (foam <= 0) {
      foam = 0.16;
      const q = body.pts[(foam * 1e4 + Math.floor(roarT * 7)) % 12 | 0];
      if (s.up > 0.05) puffs.add(s.x + (Math.floor(roarT * 13) % 7) - 3, 0.6, s.z + (Math.floor(roarT * 17) % 7) - 3, { r: 2.6, life: 1.2, tone: FOAM, vy: 1.5, alpha: 0.5 });
      if (Math.abs(q.y) < 3) puffs.add(s.x + q.x * BIG, 0.5, s.z + q.z * BIG, { r: 2.4, life: 1, tone: FOAM, vy: 1, alpha: 0.45 });
    }
    drip -= dt;
    if (drip <= 0 && s.up > 0.5) { drip = 0.22; body.mouth(mouth); puffs.add(mouth.x, mouth.y - 1, mouth.z, { r: 0.7, life: 1.3, tone: FOAM, vy: 0, fall: 9, alpha: 0.5 }); }
    // the balls of water: their way through the air, and a dark spot where they will come down
    for (const b of shots) {
      b.t += dt; b.trail -= dt;
      if (b.trail > 0 || b.t > SEA.fly) continue;
      b.trail = 0.045;
      const k = b.t / SEA.fly, high = 26, x = b.from.x + (b.to.x - b.from.x) * k, z = b.from.z + (b.to.z - b.from.z) * k, y = b.from.y + (b.to.y - b.from.y) * k + 4 * high * k * (1 - k);
      puffs.add(x, y, z, { r: 1.9, life: 0.28, tone: WATER, vy: 0, alpha: 0.95, grow: 0.3 });
      puffs.add(b.to.x, b.to.y + 0.3, b.to.z, { r: 1.2 + 2.2 * k, life: 0.12, tone: '#0b2a3a', vy: 0, alpha: 0.55, grow: 0 });
    }
    for (let i = shots.length - 1; i >= 0; i--) if (shots[i].t > SEA.fly) shots.splice(i, 1);
  }
  return {
    frame, near: () => near, brain,
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), up: +s.up.toFixed(2), hits: s.hits, dodges: s.dodges, earned: Math.round(s.earned), strike: s.strike?.phase ?? null, near: +near.toFixed(1) }),
    probe: () => ({ x: s.x + body.head.x * BIG * 0.5, y: Math.max(1, body.high() * 0.6), z: s.z + body.head.z * BIG * 0.5, r: Math.max(2, body.high() / 2), feet: [], flies: true }),
    show(on) { animal.root.visible = on; },
    dispose() { animal.dispose(); },
  };
}
