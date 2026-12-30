import { CAR } from '../../src/sim/car.ts';
import { pointInPolygon } from '../../src/sim/world.ts';
import { lawnList } from '../../src/render/lawns.ts';
import { roadDistance } from '../wet-pavement/road-distance.js';
import { REFERENCE_DRIVE } from '../../src/sim/reference-driving.ts';
import { wheelOffsets } from '../suspension.mjs';
import coastSites from './surfaces.json' with { type: 'json' };
import campus from './washington-campus.json' with {type:'json'};
import upperFort from './fort-mason/upper-surfaces.json' with {type:'json'};
import fortMason from './fort-mason/surfaces.json' with { type: 'json' };
import eastBeach from '../presidio-frontages/surfaces.json' with { type: 'json' };
import { terminalLawn, terminalPlanting } from '../embarcadero/terminal-plaza.mjs';
import { EAST_LAWN, WEST_LAWN, shoreSurface } from '../aquatic-park/site.mjs';
import { LOWER_MEADOW, onLowerMeadowPath } from './fort-mason/lower-grade.mjs';
import { numberGrid, squareAt } from '../../src/sim/number-grid.ts';
const coastal = [...eastBeach, ...coastSites, ...upperFort, ...fortMason, campus];

// Grass (drive notes 2026-11-29, item 2, "my car goes underneath the grass"): the tyres read the
// ground plus `height`. Every drawn lawn stands above the ground (the coastal turf +0.045 m, the
// street lawns +0.02, the Panhandle, Golden Gate Park and Alamo Square lawns +0.07 to +0.075), and
// meadow was -0.174, so a wheel on grass sat 0.22 to 0.25 m under the drawn turf. It now sits at the
// turf (+0.03 m, within 4.5 cm of every lawn) and rides a low ripple (GRASS_RIPPLE): the body
// trembles a little on grass, the soft-ground grip and drag below are unchanged.
export const GRASS_RIPPLE = Object.freeze({ height: 0.03, amplitude: 0.012, wavelength: 2.4 });
const materials = {
  pavement: { grip: 1, drag: 0, height: 0 },
  meadow: { grip: 0.67, drag: 0.48, height: GRASS_RIPPLE.height },
  sand: { grip: 0.53, drag: 1.45, height: -0.17 },
  wetland: { grip: 0.43, drag: 1.85, height: -0.17 },
};
const CELL_M = 100;

/** What the wheels stand on. `lawnTable` is the street table street-grass.json, which is whole from the start on. */
export function createDrivingSurface(roads, lawnTable) {
  const distanceToRoad = roadDistance(roads, 6), patches = [];
  for (const site of [...coastal, {areas: [LOWER_MEADOW,EAST_LAWN,WEST_LAWN,terminalLawn,...terminalPlanting].map(ring=>({kind:'meadow',ring}))}])
    for (const area of site.areas) {
      const x = area.ring.map((p) => p[0]),
        z = area.ring.map((p) => p[1]);
      patches.push({ kind: area.kind, bbox: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)], rings: [area.ring,...(area.holes??[])] });
    }
  // (number n of the grid is a patch, or the street table's lawn n - patches.length)
  const lawns = lawnList(lawnTable);
  const grid = numberGrid(patches.length + lawns.count, CELL_M, (n, box) => box.set(n < patches.length ? patches[n].bbox : lawns.box(n - patches.length)));
  function kind(x, z) {
    const authoredShore = shoreSurface(x, z);
    if (authoredShore && distanceToRoad(x, z) >= 0.35) return authoredShore.kind;
    if (x > -3231 && x < -3185 && z > -1220 && z < -1190 && onLowerMeadowPath(x,z)) return 'pavement';
    for (let s = squareAt(grid, x, z), n = grid.starts[s]; n < grid.starts[s + 1]; n++) {
      const item = grid.items[n];
      if (item < patches.length ? !onPatch(patches[item], x, z) : !lawns.holds(item - patches.length, x, z)) continue;
      // The municipal grass survey can include small pieces behind curbs and
      // over intersections. Give the travelled, painted street precedence.
      if (distanceToRoad(x, z) < 0.35) return 'pavement';
      return item < patches.length ? patches[item].kind : 'meadow';
    }
    return 'pavement';
  }
  function sample(car, susp, curb) {
    const sin = Math.sin(car.heading),
      cos = Math.cos(car.heading);
    const wheels = [];
    let loadSum = 0,
      grip = 0,
      drag = 0,
      soft = 0,
      wheelDrag = null;
    for (let i = 0; i < wheelOffsets.length; i++) {
      const [right, rear] = wheelOffsets[i],
        x = car.x + cos * right - sin * rear,
        z = car.z + sin * right + cos * rear;
      const surface = curb(x, z) > 0.005 ? 'pavement' : kind(x, z),
        m = materials[surface],
        weight = car.grounded ? Math.max(0, Math.min(2, susp.normalLoad[i])) : 0;
      wheels.push(surface);
      loadSum += weight;
      grip += m.grip * weight;
      // Each load is relative to one quarter of the car's weight. A wheel
      // lifting off the ground must not increase drag on the others.
      if (m.drag && weight) {
        wheelDrag ??= [0, 0, 0, 0];
        wheelDrag[i] = m.drag * weight / 4;
        drag += wheelDrag[i];
        soft += weight;
      }
    }
    return { wheels, wheelDrag, drag, grip: loadSum ? grip / loadSum : 1, soft: loadSum ? soft / loadSum : 0 };
  }
  return { kind, sample, height: (x, z) => surfaceHeight(kind(x, z), x, z),
    /** Is (x, z) on a carriageway of the road graph? (The people ask it: a body knocked over there lies on the asphalt, promenade/crowd.mjs fallFloor.) */
    onRoad: (x, z) => distanceToRoad(x, z) === 0 };
}
function onPatch({ bbox: [x0, z0, x1, z1], rings }, x, z) {
  if (x < x0 || z < z0 || x > x1 || z > z1) return false;
  return pointInPolygon(x, z, rings[0]) && !rings.some((r, i) => i > 0 && pointInPolygon(x, z, r));
}

/** The tyre's height over the ground on a surface kind at (x, z): grass adds its ripple. */
export function surfaceHeight(kind, x, z) {
  const m = materials[kind];
  if (kind !== 'meadow') return m.height;
  const k = (2 * Math.PI) / GRASS_RIPPLE.wavelength;
  return m.height + GRASS_RIPPLE.amplitude * Math.sin(k * x + 1.3 * Math.sin(0.37 * k * z)) * Math.sin(k * 0.83 * z + 0.6);
}

export function rollingResistance(car, surface, dt) {
  if (!surface.drag || !car.grounded) return car;
  let { speed, lateral, yawRate } = car;
  for (let i = 0; i < wheelOffsets.length; i++) {
    const drag = surface.wheelDrag[i];
    if (!drag) continue;
    const [right, rear] = wheelOffsets[i];
    // Resist each hub's motion, including rotation about the centre.
    const forward = car.speed - right * car.yawRate;
    const side = car.lateral - rear * car.yawRate;
    const v = Math.hypot(forward, side);
    if (!v) continue;
    // Near rest, bound the combined impulse by each wheel's share of
    // the stopping impulse, allowing for its leverage about the centre.
    const leverage = 1 + (right * right + rear * rear) / CAR.yawK2;
    const fraction = drag * Math.min(dt / v, 1 / (surface.drag * leverage));
    speed -= fraction * forward;
    lateral -= fraction * side;
    yawRate += fraction * (right * forward + rear * side) / CAR.yawK2;
  }
  return { ...car, speed, lateral, yawRate };
}

// Grip rises less than proportionally with load, so weight transferred
// to an outside tyre cannot fully replace the inside tyre's lost grip.
// Keep the original grip at static load. Zero sensitivity is linear.
export function tireContactLimits(car, suspension, surfaces, wetness, loadSensitivity = 0) {
  const capacity = surfaces.map((surface, i) => {
    const load = car.grounded ? Math.max(0, suspension.normalLoad[i]) : 0;
    const wetGrip = surface === 'pavement' ? 1 - 0.12 * wetness : 1;
    const effectiveLoad = load / (1 + loadSensitivity * (load - 1));
    return (REFERENCE_DRIVE.grip * materials[surface].grip * wetGrip * effectiveLoad) / 4;
  });
  // At a crawl absorb short terrain facets. When a car is carrying upward
  // momentum, or approaching a crest at road speed, let gravity decide contact.
  const followRoad = car.grounded && Math.hypot(car.speed, car.lateral) < 12 && car.vy < 1.25;
  return { capacity, followRoad, halfTrack: wheelOffsets[1][0], yawK2: CAR.yawK2 };
}
