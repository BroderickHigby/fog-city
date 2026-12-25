// The old biplane of Crissy Field: what it does (plane-brain.mjs) on the screen, in the ears and in the wallet.
import { streetChain } from '../cable-car/route.mjs';
import { lineOf } from './runaway-brain.mjs';
import { createPlane, loopPose, PLANE } from './plane-brain.mjs';
import { createPlaneBody, SCALE } from './plane-body.js';

/** The road along the old airfield. */
export const ROAD = Object.freeze({ name: 'Mason St', from: 'n54193000', to: 'n51523000' });

export async function start(hands) {
  const { scene, floor, puffs, sound, say, pay } = hands;
  const line = lineOf(streetChain(hands.roads, ROAD.name, ROAD.from, ROAD.to).points);
  const brain = createPlane(line), s = brain.state, body = createPlaneBody(scene, floor);
  sound.want('plane-engine', 'plane-dive', 'parcel-pop');
  let near = Infinity, hum = 0, smoke = 0, serial = 0;
  const tell = (o) => say({ key: 'wild-plane', ...o }), hear = (id, o = {}) => sound.play(id, { x: s.x, z: s.z, ear: hands.ear(), near: 40, far: 520, ...o });
  function on(e) {
    if (e.type === 'dive') { hear('plane-dive', { gain: 1 }); tell({ title: 'A blast from the past!', line: 'Catch the airmail', tone: 'gold', priority: 2 }); }
    else if (e.type === 'loop') hear('plane-dive', { gain: 0.5, rate: 0.8 });
    else if (e.type === 'caught') {
      hear('parcel-pop', { x: e.x, z: e.z, gain: 0.9 }); pay('plane-' + ++serial, e.dollars);
      tell(e.all ? { title: 'All the mail! +$' + e.dollars, tone: 'gold', priority: 2 } : { title: 'Airmail ' + e.count + ' of ' + PLANE.parcels + ' +$' + e.dollars, tone: 'mint', priority: 2, ms: 1300 });
      const y = floor(e.x, e.z); for (let i = 0; i < 10; i++) { const a = i * 2.4; puffs.add(e.x, y + 0.8, e.z, { r: 0.3, life: 0.9, tone: ['#b5302a', '#efe3c2', '#d3a640'][i % 3], vx: Math.sin(a) * 5, vz: Math.cos(a) * 5, vy: 5, fall: 9, grow: 0.3, alpha: 0.95 }); }
    }
  }
  return {
    frame(dt, p) {
      for (let left = Math.min(dt, 0.25); left > 1e-6;) { const h = Math.min(left, 1 / 30); for (const e of brain.step(h, p, hands.people)) on(e); left -= h; }
      near = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
      if (dt <= 0) return;
      body.frame(dt, s, p);
      hum -= dt; if (hum <= 0 && near < 520) { hum = 1.1; hear('plane-engine', { gain: 0.75, rate: 0.85 + s.v / 90 }); }
      // white smoke behind it in a loop and over the road
      smoke -= dt;
      if (smoke <= 0 && (s.loop > 0 || s.mode === 'dive' || s.mode === 'climb')) { smoke = 0.07; const q = body.root.position; puffs.add(q.x - Math.sin(s.heading) * 5, q.y, q.z + Math.cos(s.heading) * 5, { r: 0.9, life: 3.2, tone: '#f4f1ea', vy: 0.3, alpha: 0.6, grow: 2.2 }); }
    },
    near: () => near, brain,
    info: () => ({ mode: s.mode, x: +s.x.toFixed(1), z: +s.z.toFixed(1), high: +(s.high + loopPose(s.loop).up).toFixed(1), v: +s.v.toFixed(1), sent: s.sent, caught: s.caught, near: +near.toFixed(1) }),
    probe: () => ({ x: s.x, y: body.root.position.y, z: s.z, r: 4 * SCALE, feet: [], flies: true }),
    show(on) { body.show(on); },
    dispose() { body.dispose(); },
  };
}
