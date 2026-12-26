// The T. rex of the bison paddock in Golden Gate Park: what it does (trex-brain.mjs) on the screen, in the ears and in the wallet.
import { loadAnimal } from './animal.js';
import { createGait } from './trex-gait.js';
import { createTrex, PADDOCK } from './trex-brain.mjs';
import model from './models/trex.glb?url';
import scales from './models/scales.webp?url';

const VOICES = ['trex-step', 'trex-growl', 'trex-snap', 'trex-roar'];

/** hands: see index.js. Resolves to { frame, info, dispose }. */
export async function start(hands) {
  const { scene, floor, puffs, sound, kick, jolt, say, pay } = hands;
  const animal = await loadAnimal(model, scales, { bump: 0.9 });
  const brain = createTrex({ blocked: hands.blocked }), s = brain.state;
  scene.add(animal.root);
  const gait = createGait(animal, floor);
  sound.want(...VOICES);
  let roar = 0, roarT = 9, serial = 0, near = Infinity;

  function dust(p, k) {
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + p.x; puffs.add(p.x + Math.sin(a) * 0.7, p.y + 0.35, p.z + Math.cos(a) * 0.7, { r: 0.7 + 0.7 * k, life: 1.1 + 0.4 * k, vx: Math.sin(a) * 2.2 * k, vz: Math.cos(a) * 2.2 * k, vy: 0.5 + 0.5 * k, alpha: 0.3 + 0.18 * k }); }
  }
  const ear = () => hands.ear();
  const hear = (id, o = {}) => sound.play(id, { x: s.x, z: s.z, ear: ear(), ...o });
  const onStep = (foot, k) => {
    dust(foot, k);
    // (a car at the curb under its foot is kicked away)
    hands.push({ x: foot.x, z: foot.z, r: 1.1, dx: Math.sin(s.heading), dz: -Math.cos(s.heading), v: 2.5 + 0.3 * s.speed });
    hear('trex-step', { gain: 0.75 * k + 0.15, rate: 0.92 + 0.16 * ((foot.x * 7.3) % 1), near: 11, far: 150 });
    if (near < 45) jolt((0.35 + 0.5 * k) * (1 - near / 45));
  };

  function tell(events) {
    for (const e of events) {
      if (e.type === 'spot') say({ title: 'T. rex!', line: 'It saw you. Drive!', key: 'wild-trex', tone: 'coral', priority: 2 });
      else if (e.type === 'roar') { roarT = 0; hear('trex-roar', { gain: e.big ? 1 : 0.7, near: 26, far: 420 }); if (near < 60 && e.big) jolt(0.55); }
      else if (e.type === 'wind') hear('trex-growl', { gain: 0.85, near: 18 });
      else if (e.type === 'snap') hear('trex-snap', { gain: 0.9, near: 16 });
      else if (e.type === 'kick') { kick(e); jolt(0.9); }
      else if (e.type === 'bitten') { hear('trex-step', { gain: 1, rate: 1.4 }); say({ title: 'Chomp!', key: 'wild-trex', tone: 'coral', priority: 2 }); }
      else if (e.type === 'dodge' && e.dodges % 3 === 1) say({ title: 'It missed you!', key: 'wild-trex', tone: 'mint', priority: 1, ms: 1800 });
      else if (e.type === 'under') say({ title: 'Under the T. rex!', line: '+$40', key: 'wild-trex', tone: 'gold', priority: 2 });
      else if (e.type === 'fell') { roarT = 0; hear('trex-roar', { gain: 0.8, rate: 1.3, near: 26 }); jolt(1); for (let i = 0; i < 5; i++) dust({ x: s.x + (i - 2) * 1.3, y: floor(s.x, s.z), z: s.z + ((i * 7) % 5) - 2 }, 1); say({ title: 'You felled the T. rex!', line: '+$80. It gets up angry.', key: 'wild-trex', tone: 'gold', priority: 2 }); }
      else if (e.type === 'away' || e.type === 'over') {
        if (e.dollars > 0) pay('trex-' + ++serial, e.dollars);
        if (e.type === 'away') say({ title: 'You got away! +$' + e.dollars, line: Math.round(e.seconds) + ' s with a T. rex', key: 'wild-trex', tone: 'gold', priority: 2 });
        else if (e.dollars > 0) say({ title: '+$' + e.dollars, line: 'for running with the T. rex', key: 'wild-trex', tone: 'gold', priority: 1 });
      }
    }
  }

  /** dt: game seconds since the last frame (0 while paused); p: the player as the brain wants it. */
  function frame(dt, p) {
    near = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
    // (steps of 1/30 s at most: a slow frame never jumps over the car)
    for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); tell(brain.step(h, p)); left -= h; }
    roarT += dt;
    const open = roarT < 2.2 ? Math.min(1, roarT * 6) * Math.min(1, (2.2 - roarT) * 1.6) : 0;
    roar += (open - roar) * (1 - Math.exp(-dt * 18));
    const awake = !['graze', 'home', 'down'].includes(s.mode);
    if (dt > 0) gait.frame(dt, s, { look: awake && p ? p : null, roar, snap: s.snap > 0 ? 1 : s.wind > 0 ? -1 : 0, onStep });
  }
  return {
    frame, near: () => near,
    /** Where it is, for the small map and tests. */
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), speed: +s.speed.toFixed(1), chased: +s.chased.toFixed(1), earned: Math.round(s.earned), dodges: s.dodges, near: +near.toFixed(1) }),
    /** For tests: its middle, its size and its feet. */
    probe: () => ({ x: s.x, y: animal.root.position.y + 3, z: s.z, r: 3.5, feet: s.mode === 'down' ? [] : gait.feet() }),
    brain,
    show(on) { animal.root.visible = on; },
    dispose() { animal.dispose(); },
  };
}
export const HOME = PADDOCK;
