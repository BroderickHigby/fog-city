// The F line's two streetcars on the Fisherman's Wharf loop (waterfront/wharf-streetcar, since Dec 30)
// for the drive core: the game's own service (service.mjs stepService) on the loop its route.mjs
// builds (Jefferson St west, Jones St south, a layover at Jones & Beach, Beach St east, one block of
// Powell St back), run as its index.js runs it for main.js: the overhead poles and each car's ten body
// circles for the cab's step (`nearby`; a car is a 20 t ImpactBody the rails hold, a pole a fixed
// post), the points along each car the traffic gives way to (`yieldPoints`), one fixed tick
// (`update`), a race's hold on the street (`setHold`: a car stops short of it, and one already on the
// held street goes off it until the race is over) and a new drive (`reset`). index.js draws with
// three.js, which the core has not, so its few lines of glue are mirrored here and held to it by the
// drift guard, and visionos/tests/wharf-streetcars.spec-node.mjs runs index.js itself beside this.
//
// The rails and the overhead line are the street's and are in the scenery (capture-scenery.mjs keeps
// the group's `wharf-streetcar-rails` and `wharf-streetcar-overhead`); the cars move, so the app
// draws them from `packed()` with the same PCC model as the Embarcadero's (streetcar.fcm), as
// index.js draws them: the body, the folding doors open on the kerb side while a car dwells at a
// stop, and the 'F Fisherman’s Wharf' sign at both ends. The game has no sound of its own for them.
import { buildLoop, pathAt } from '../../waterfront/wharf-streetcar/route.mjs';
import { initialState, stepService, carPose, HALF, HW } from '../../waterfront/wharf-streetcar/service.mjs';
import { BOX, WAKE_M, HIDE_M, CARS, STOPS } from '../../waterfront/wharf-streetcar/site.mjs';
import { SPEC } from '../../waterfront/streetcar/layout.mjs';
import { poleCircles } from '../../waterfront/streetcar/overhead.mjs';
import OVERHEAD_POLES from '../../waterfront/wharf-streetcar/overhead.json' with { type: 'json' };

/** index.js POLES: the overhead poles, baked by make-overhead.mjs: { s, x, z, u, hx, hz }. */
export const WHARF_POLES = OVERHEAD_POLES.poles.map(([s, x, z, u, hx, hz]) => ({ s, x, z, u, hx, hz }));
/** index.js RAIL_LIFT: the rails' top over the ground function (just under the lane paint). */
export const WHARF_RAIL_LIFT = 0.272;
/**
 * index.js's reaches and its draw: nothing of the loop within `nearM` of a point farther than that
 * from the loop's box (`nearby`: `boxDistance(point.x, point.z) > 60`), a car's circles only within
 * `carM` of it, the traffic's yield points every `yieldStep` m from `-HALF` to `HALF + yieldAhead`
 * with radius `yieldR`, a vehicle or person an obstacle within `obstacleM` of the box (radius
 * `vehicleR`, `personR`), main.js's reach for the yield points (`< 260` each way), and the doors'
 * swing at full open and their hinge in from the side (draw: `* 1.45`, `HW - 0.02`). The cars are
 * built within WAKE_M of the box and drawn within HIDE_M (index.js view).
 */
export const WHARF_CARS = Object.freeze({
  nearM: 60, carM: 40, circles: 10, yieldStep: 3, yieldAhead: 4, yieldR: 1.4, obstacleM: 30, vehicleR: 1.0, personR: 0.35,
  yieldM: 260, swing: 1.45, inset: 0.02, wakeM: WAKE_M, hideM: HIDE_M,
});
/**
 * Each car in packed(), as index.js draw() places it: its body over the rail top between its trucks
 * (service.mjs carPose), compass heading and pitch, `open` (its doors' opening while it dwells at a
 * stop, 0 shut to 1: `car.mode === 'dwell' ? car.door : 0`), `away` (1 while a race holds the street
 * it was on: folded out of sight, not solid) and its speed.
 */
export const WHARF_CAR_FIELDS = Object.freeze(['x', 'y', 'z', 'heading', 'pitch', 'open', 'away', 'v']);

/** index.js boxDistance: how far (x, z) is from the loop's box. */
export function wharfBoxDistance(x, z) {
  const [x0, z0, x1, z1] = BOX;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}

/**
 * index.js createWharfStreetcars without its drawing: `ground`, main.js's terrainGround, under the
 * rails (railTop = ground + RAIL_LIFT).
 */
export function createWharfStreetcars({ ground }) {
  const path = buildLoop();
  const railTop = (x, z) => ground(x, z) + WHARF_RAIL_LIFT;
  let state = initialState(path, CARS), hold = null;
  const W = WHARF_CARS;

  /** index.js bodies: each car not away as an ImpactBody for the cab's step. Rails hold it: it is not pushed. */
  function bodies() {
    return state.cars.filter((car) => !car.away).map((car) => {
      const p = carPose(path, car, railTop);
      const body = { key: car.id, mass: SPEC.car.mass, x: p.x, z: p.z, vx: p.tx * car.v, vz: p.tz * car.v, box: { heading: p.heading, hl: HALF, hw: HW }, y: p.y, kind: 'streetcar', height: SPEC.car.height };
      return { p, body };
    });
  }

  return {
    path,
    get state() { return state; },
    /** index.js nearby: the poles within 40 m, then each near car's ten circles along its body, each carrying the car's body. */
    nearby(point) {
      if (wharfBoxDistance(point.x, point.z) > W.nearM) return [];
      const out = poleCircles(WHARF_POLES, point);
      for (const { p, body } of bodies()) {
        if (Math.hypot(point.x - p.x, point.z - p.z) > W.carM) continue;
        const span = HALF - HW;
        for (let i = 0; i < W.circles; i++) { const o = -span + (2 * span * i) / (W.circles - 1); out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: HW, person: false, body }); }
      }
      return out;
    },
    /** index.js yieldPoints: points along each car that traffic gives way to (as the cable cars'). */
    yieldPoints() {
      const out = [];
      for (const { p } of bodies()) for (let o = -HALF; o <= HALF + W.yieldAhead; o += W.yieldStep) out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: W.yieldR, streetcar: true });
      return out;
    },
    setHold(fn) { hold = typeof fn === 'function' ? fn : null; },
    /** index.js update: one fixed tick. vehicles: [{ state: { x, z } }] or [{ x, z }]; people: [{ x, z }]. */
    update({ dt = 1 / 60, vehicles = [], people = [] } = {}) {
      const obstacles = [];
      for (const v of vehicles) { const s = v.state ?? v; if (s && Number.isFinite(s.x) && wharfBoxDistance(s.x, s.z) < W.obstacleM) obstacles.push({ x: s.x, z: s.z, r: W.vehicleR }); }
      for (const p of people) if (p && wharfBoxDistance(p.x, p.z) < W.obstacleM) obstacles.push({ x: p.x, z: p.z, r: W.personR });
      state = stepService(path, state, { dt, obstacles, held: hold });
    },
    /** index.js reset: the cars where the loop starts them (initialState). */
    reset() { state = initialState(path, CARS); },
    /** WHARF_CAR_FIELDS for each car, as index.js draw() places it. */
    packed() {
      const out = [];
      for (const car of state.cars) {
        const p = carPose(path, car, railTop);
        out.push(p.x, p.y, p.z, p.heading, p.pitch, car.mode === 'dwell' ? car.door : 0, car.away ? 1 : 0, car.v);
      }
      return out;
    },
    /** The loop as the app sets it up: the box it is built and drawn round, the cars, the stops, the doors' swing. */
    info() {
      return {
        source: 'waterfront/wharf-streetcar', cars: state.cars.map((c) => c.id), box: [...BOX], wakeM: W.wakeM, hideM: W.hideM,
        doors: { swing: W.swing, inset: W.inset }, fields: WHARF_CAR_FIELDS, sign: 'wharf', length: path.length,
        stops: path.stops.map((s) => ({ id: s.id, name: s.name, ...(({ x, z }) => ({ x, z }))(pathAt(path, s.s)) })),
        poles: WHARF_POLES.length,
      };
    },
  };
}
export { STOPS as WHARF_STOPS };
