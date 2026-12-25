// The flying saucer over Twin Peaks: what it does (ufo-brain.mjs) on the screen, in the ears and in the wallet.
import { createUfo, UFO } from './ufo-brain.mjs';
import { createUfoBody } from './ufo-body.js';

export async function start(hands) {
  const { scene, floor, puffs, sound, kick, jolt, say, pay } = hands;
  const brain = createUfo(), s = brain.state, body = createUfoBody(floor);
  scene.add(body.root);
  sound.want('ufo-hum', 'ufo-beam', 'ufo-zip');
  let near = Infinity, hum = 0, dust = 0, serial = 0;
  const tell = (o) => say({ key: 'wild-ufo', ...o }), hear = (id, o = {}) => sound.play(id, { x: s.x, z: s.z, ear: hands.ear(), near: 45, far: 600, ...o });
  function on(e) {
    if (e.type === 'kick') kick(e);
    else if (e.type === 'hunt') { hear('ufo-beam', { gain: 0.8 }); tell(e.first ? { title: 'A UFO wants your car!', line: 'Outrun the beam, or go for a ride', tone: 'coral', priority: 2 } : { title: 'It is after you again!', tone: 'coral', priority: 2, ms: 1800 }); }
    else if (e.type === 'caught') { hear('ufo-beam', { gain: 1, rate: 1.4 }); tell({ title: 'Going up!', tone: 'gold', priority: 2, ms: 1800 }); }
    else if (e.type === 'flung') { hear('ufo-zip', { gain: 1, rate: 0.8 }); jolt(0.6); if (e.dollars) pay('ufo-' + ++serial, e.dollars); tell({ title: 'Wheee!' + (e.dollars ? ' +$' + e.dollars : ''), tone: 'gold', priority: 2 }); }
    else if (e.type === 'escaped') { if (e.dollars) pay('ufo-' + ++serial, e.dollars); tell({ title: 'You got away!' + (e.dollars ? ' +$' + e.dollars : ''), tone: 'mint', priority: 2 }); }
    else if (e.type === 'leave') hear('ufo-zip', { gain: 1 });
  }
  return {
    frame(dt, p) {
      near = p && s.mode !== 'away' ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
      for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p)) on(e); left -= h; }
      body.root.visible = s.mode !== 'away';
      if (dt <= 0 || s.mode === 'away') return;
      body.frame(dt, s, p, UFO.spot);
      hum -= dt; if (hum <= 0 && near < 350) { hum = 1.55; hear('ufo-hum', { gain: 0.5, rate: 1 + Math.min(0.5, Math.hypot(s.vx, s.vz) / 50) }); }
      // dust and dry grass that the beam pulls up
      dust -= dt;
      if (dust <= 0 && s.beam > 0.5) { dust = 0.07; const a = (serial + s.t * 23) % 6.283, r = UFO.spot * (0.3 + 0.6 * ((s.t * 7.3) % 1)), x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r; puffs.add(x, floor(x, z) + 0.2, z, { r: 0.45, life: 1.6, tone: '#c9d9a0', vx: -Math.sin(a) * 2, vz: -Math.cos(a) * 2, vy: 7, alpha: 0.5, grow: 0.8 }); }
    },
    near: () => near, brain,
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), high: +s.high.toFixed(1), beam: +s.beam.toFixed(2), rides: s.rides, escapes: s.escapes, near: +near.toFixed(1) }),
    probe: () => (s.mode === 'away' ? { x: s.x, y: -500, z: s.z, r: 0.01, feet: [], flies: true } : { x: s.x, y: body.at.y, z: s.z, r: body.radius * 0.6, feet: [], flies: true }),
    show(on) { body.root.visible = on && s.mode !== 'away'; },
    dispose() { body.dispose(); },
  };
}
