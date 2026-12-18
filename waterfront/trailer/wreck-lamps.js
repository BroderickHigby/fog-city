// The lamps in the wreck take (trailer review of assembly v3: "the headlights on the wet road bloom into a white
// patch about 40 % of the frame width", chase f360-440). Fixed at the lamps, not in the look's bloom. The patch
// itself is a street lamp's light pool on the road by the median (night-lights' additive `night-street-pools`
// decal, raised by the cinema level), not a car's beam: at 16:50 dusk the pools are at this take's `pools` share.
// The car lamps get the same care:
//  - a beam that points down at the road close by (a car on its side or roof, or in the air upside down) puts all
//    its light in a small pool: its intensity falls with the square of the distance to that pool (beamScale);
//  - Dax's left lamp breaks on the kerb (the clip), his right one at the first landing (the glass is in wreck-fx);
//  - the taxi's beams at `taxi` of their weather intensity for this take (the low chase camera looks over its
//    bonnet straight down their pool on the wet road).
// The vehicle's beams are found by their make (vehicle.js: SpotLight 0xffe6c4, 40 m, 0.33 rad); setWeather sets
// their base, this scales it each drawn frame. Only the wreck preset uses it.
import * as T from 'three';

/**
 * Share of its intensity a beam keeps: 1 for a beam aimed down the road (its axis meets the road `reach` m or
 * more away, or not at all), (d / reach)^2 when it meets the road at d m, never under `floor`.
 * pos: the lamp's world position, dir: its unit axis, groundY: the road's height under it.
 */
export function beamScale(pos, dir, groundY, { reach = 12, floor = .06 } = {}) {
  if (!(dir.y < -1e-3)) return 1;
  const d = Math.max(0, pos.y - groundY) / -dir.y;
  return d >= reach ? 1 : Math.max(floor, (d / reach) ** 2);
}

/** Dax's lamp `side` (-1 left, 1 right) at wreck time t: 1 lit, 0 broken (left at the clip, right at the first landing). */
export function daxLamp(sim, side, t) {
  const firstHit = sim.events.find((e) => e.kind === 'hit')?.t ?? sim.restAt;
  const at = side < 0 ? sim.clipAt : firstHit;
  if (t < at - .12) return 1;
  if (t >= at) return 0;
  // (a short flicker as the lamp goes)
  return Math.floor((t - at) * 50) % 2 ? .25 : 1;
}

export const isHeadBeam = (o) => o.isSpotLight && Math.abs(o.angle - .33) < 1e-3 && o.distance === 40;

export function createWreckLamps({ scene, sim, groundAt = () => 0, taxi = .5, pools = 1 }) {
  let beams = [], found = -1;
  const dimmed = new WeakSet();
  const p = new T.Vector3(), q = new T.Vector3();
  const stats = { beams: 0, dax: 0, taxi: 0, scaleMin: 1, pools: 0 };
  function refresh() {
    beams = [];
    scene.traverse((o) => {
      if (isHeadBeam(o)) beams.push(o);
      // (the street lamps' pools on the road: their shared material's colour, once; tiles stream in, so it looks again)
      const m = o.material;
      if (pools !== 1 && m && !Array.isArray(m) && m.name === 'night-street-pools' && !dimmed.has(m) && m.uniforms?.uColor?.value?.isColor) {
        dimmed.add(m); m.uniforms.uColor.value.multiplyScalar(pools); stats.pools++;
      }
    });
    stats.beams = beams.length;
  }
  return {
    /** t: wreck time; dax, car: the drawn poses ({ x, z }) of Dax's car and the taxi. */
    update(t, dax, car) {
      if (found < 0 || ++found % 60 === 0) { refresh(); found = Math.max(found, 0); }
      stats.dax = stats.taxi = 0;
      for (const b of beams) {
        // (the weather's intensity is the base: kept until setWeather writes a new one)
        if (b.userData.trailerSet === undefined || Math.abs(b.intensity - b.userData.trailerSet) > 1e-6) b.userData.trailerBase = b.intensity;
        const base = b.userData.trailerBase;
        b.getWorldPosition(p);
        const near = (c) => c && Math.hypot(p.x - c.x, p.z - c.z) < 4;
        let k = 1;
        if (near(dax)) { stats.dax++; k = daxLamp(sim, b.position.x < 0 ? -1 : 1, t); }
        else if (near(car)) { stats.taxi++; k = taxi; }
        else { b.userData.trailerSet = b.intensity; continue; }
        b.target.getWorldPosition(q).sub(p).normalize();
        const s = beamScale(p, q, groundAt(p.x, p.z));
        stats.scaleMin = Math.min(stats.scaleMin, s);
        b.intensity = base * k * s;
        b.userData.trailerSet = b.intensity;
      }
    },
    info: () => ({ ...stats, scaleMin: +stats.scaleMin.toFixed(3) }),
  };
}
