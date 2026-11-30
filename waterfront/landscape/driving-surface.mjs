import { CAR } from '../../src/sim/car.ts';
import { pointInPolygon } from '../../src/sim/world.ts';
import { grassShapes } from '../../src/render/grass.ts';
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
const key = (x, z) => Math.floor(x / 100) + ',' + Math.floor(z / 100);

export function createDrivingSurface(roads, lawns) {
  const cells = new Map(),
    distanceToRoad = roadDistance(roads, 6);
  function add(kind, bbox, rings) {
    const [x0, z0, x1, z1] = bbox;
    for (let cx = Math.floor(x0 / 100); cx <= Math.floor(x1 / 100); cx++)
      for (let cz = Math.floor(z0 / 100); cz <= Math.floor(z1 / 100); cz++) {
        const k = cx + ',' + cz;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push({ kind, bbox, rings });
      }
  }
  for (const site of [...coastal, {areas: [LOWER_MEADOW,EAST_LAWN,WEST_LAWN,terminalLawn,...terminalPlanting].map(ring=>({kind:'meadow',ring}))}])
    for (const area of site.areas) {
      const x = area.ring.map((p) => p[0]),
        z = area.ring.map((p) => p[1]);
      add(area.kind, [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)], [area.ring,...(area.holes??[])]);
    }
  for (const lawn of grassShapes(lawns)) add('meadow', lawn.bbox, lawn.rings);
  function kind(x, z) {
    const authoredShore = shoreSurface(x, z);
    if (authoredShore && distanceToRoad(x, z) >= 0.35) return authoredShore.kind;
    if (x > -3231 && x < -3185 && z > -1220 && z < -1190 && onLowerMeadowPath(x,z)) return 'pavement';
    for (const patch of cells.get(key(x, z)) ?? []) {
      const [x0, z0, x1, z1] = patch.bbox;
      if (x < x0 || z < z0 || x > x1 || z > z1) continue;
      if (
        !pointInPolygon(x, z, patch.rings[0]) ||
        patch.rings.some((r, i) => i > 0 && pointInPolygon(x, z, r))
      )
        continue;
      // The municipal grass survey can include small pieces behind curbs and
      // over intersections. Give the travelled, painted street precedence.
      if (distanceToRoad(x, z) < 0.35) return 'pavement';
      return patch.kind;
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
      dragRight = 0,
      dragRear = 0;
    for (let i = 0; i < wheelOffsets.length; i++) {
      const [right, rear] = wheelOffsets[i],
        x = car.x + cos * right - sin * rear,
        z = car.z + sin * right + cos * rear;
      const surface = curb(x, z) > 0.005 ? 'pavement' : kind(x, z),
        m = materials[surface],
        weight = Math.min(2, susp.normalLoad[i]);
      wheels.push(surface);
      loadSum += weight;
      grip += m.grip * weight;
      drag += m.drag * weight;
      dragRight += right * m.drag * weight;
      dragRear += rear * m.drag * weight;
      if (surface !== 'pavement') soft += weight;
    }
    return loadSum > 0 && car.grounded
      ? {
          grip: grip / loadSum,
          drag: drag / loadSum,
          dragRight: drag ? dragRight / drag : 0,
          dragRear: drag ? dragRear / drag : 0,
          soft: soft / loadSum,
          wheels,
        }
      : { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  }
  return { kind, sample, height: (x, z) => surfaceHeight(kind(x, z), x, z) };
}

/** The tyre's height over the ground on a surface kind at (x, z): grass adds its ripple. */
export function surfaceHeight(kind, x, z) {
  const m = materials[kind];
  if (kind !== 'meadow') return m.height;
  const k = (2 * Math.PI) / GRASS_RIPPLE.wavelength;
  return m.height + GRASS_RIPPLE.amplitude * Math.sin(k * x + 1.3 * Math.sin(0.37 * k * z)) * Math.sin(k * 0.83 * z + 0.6);
}

export function rollingResistance(car, surface, dt) {
  if (!surface.drag) return car;
  const speed = Math.hypot(car.speed, car.lateral);
  if (speed < 0.001) return car;
  const keep = Math.max(0, 1 - (surface.drag * dt) / speed);
  // Apply the resisting force where the loaded tires actually meet the soft
  // ground. With only the right wheels in sand, the nose pulls to the right.
  const spin =
    ((1 - keep) * (surface.dragRight * car.speed + surface.dragRear * car.lateral)) / CAR.yawK2;
  return { ...car, speed: car.speed * keep, lateral: car.lateral * keep, yawRate: car.yawRate + spin };
}

// Each tire can transmit at most its share of μN. Normalize by vehicle mass
// so the planar integrator receives an acceleration, in m/s², at each corner.
export function tireContactLimits(car, suspension, surfaces, wetness) {
  const capacity = surfaces.map((surface, i) => {
    const load = car.grounded ? Math.max(0, suspension.normalLoad[i]) : 0;
    const wetGrip = surface === 'pavement' ? 1 - 0.12 * wetness : 1;
    return (REFERENCE_DRIVE.grip * materials[surface].grip * wetGrip * load) / 4;
  });
  // At a crawl absorb short terrain facets. When a car is carrying upward
  // momentum, or approaching a crest at road speed, let gravity decide contact.
  const followRoad = car.grounded && Math.hypot(car.speed, car.lateral) < 12 && car.vy < 1.25;
  return { capacity, followRoad, halfTrack: wheelOffsets[1][0], yawK2: CAR.yawK2 };
}
