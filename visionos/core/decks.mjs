// The decks and aprons the game's tyres stand on beside the course (waterfront/main.js tireHeight
// and the `curbs.contact` its car steps on):
//   - the Ferry Building forecourt's apron (street-fixes/forecourt.mjs createForecourt), and the
//     north piers' floors (embarcadero/pier-*-site.mjs, main.js northPierHeight): pure modules of the
//     game, called here as main.js calls them;
//   - the south waterfront's walkable decks (south-waterfront/index.js deckHeight), which the game
//     builds with its page: export-slice.mjs reads the game's own plan of them on the whole city and
//     the slice carries the parts within reach of the course (`decks`); the few lines index.js puts
//     them together with are copied here under a drift guard;
//   - Pier 39's entrance platforms (pier39/site.js platformHeight), also a page module: its data is
//     the game's own grounds.json, its few lines copied under a drift guard.
// China Basin's deck, the west bluff's, the Aquatic Park shore and the Presidio's kerbs lie far from
// this course (none within the slice's reach); the harbour's grade by the Marina is past its finish.
import { createForecourt } from '../../waterfront/street-fixes/forecourt.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/index.mjs';
import { frame } from '../../waterfront/south-waterfront/plan.mjs';
import { lawnHeight } from '../../waterfront/south-waterfront/lawns.js';
import grounds from '../../waterfront/pier39/grounds.json' with { type: 'json' };
import { pier19ArchFloor } from '../../waterfront/embarcadero/pier-nineteen-gate-site.mjs';
import { pier19Floor } from '../../waterfront/embarcadero/pier-nineteen-south-site.mjs';
import { gableFloor } from '../../waterfront/embarcadero/pier-seventeen-gable-site.mjs';
import { pier17Floor } from '../../waterfront/embarcadero/pier-seventeen-site.mjs';
import { northApronFloor } from '../../waterfront/embarcadero/pier-fifteen-north-site.mjs';
import { gateFloor } from '../../waterfront/embarcadero/pier-fifteen-gate-site.mjs';
import { pierFifteenFloor } from '../../waterfront/embarcadero/pier-fifteen-site.mjs';
import { northFloor } from '../../waterfront/embarcadero/pier-nine-north-site.mjs';
import { createYard } from '../../waterfront/marina-landmarks/fort-mason-yard.mjs';
import { createPlazaTop } from '../../waterfront/real-halls/peace-plaza.mjs';

/** main.js: `const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);` with `curbTop = stoneTop(routeCurbs.segments)`. */
export function makeForecourt(routeCurbs, terrainGround) {
  return createForecourt(routeCurbs, terrainGround, stoneTop(routeCurbs.segments));
}

/** main.js northPierHeight: "Tires, walking and water checks must agree wherever the pier decks overlap." */
// (and since Dec 29 the Fort Mason yard's level edge by the seawall, marina-landmarks/fort-mason-yard.mjs, and Japantown's
// Peace Plaza, real-halls/peace-plaza.mjs: main.js `const fortMasonYard = createYard(terrainGround), peacePlazaTop = createPlazaTop(terrainGround);`)
export function northPierHeight(terrainGround) {
  const fortMasonYard = createYard(terrainGround), peacePlazaTop = createPlazaTop(terrainGround);
  return (x,z) =>
    pier19ArchFloor(x,z,terrainGround) ?? pier19Floor(x,z,terrainGround) ??
    gableFloor(x,z,terrainGround) ?? pier17Floor(x,z,terrainGround) ??
    northApronFloor(x,z,terrainGround) ?? gateFloor(x,z,terrainGround) ??
    pierFifteenFloor(x,z) ?? northFloor(x,z) ?? fortMasonYard.edge(x,z) ?? peacePlazaTop(x,z);
}

// ---------- the south waterfront's decks (south-waterfront/index.js) ----------

// Gangway and float top faces are rectangles. Project onto their surveyed axis
// so the walking surface meets both rail edges at exactly the rendered elevation.
function boardingSurface(id, a, b, width) {
  const {dx, dz, nx, nz, L} = frame(a,b);
  const half = width / 2;
  const corner = ([x,z], side) => [x+side*nx*half,z+side*nz*half];
  const polygon = [corner(a,-1),corner(b,-1),corner(b,1),corner(a,1)];
  return {
    id, polygon, top:Math.max(a[2],b[2]),
    heightAt(x,z) {
      const along=(x-a[0])*dx+(z-a[1])*dz, across=(x-a[0])*nx+(z-a[1])*nz;
      // Roundoff comes from transforming the same endpoint to and from the world grid.
      if(along < -1e-7 || along > L+1e-7 || Math.abs(across) > half+1e-7) return null;
      return a[2]+(b[2]-a[2])*Math.max(0,Math.min(1,along/L));
    },
  };
}

/**
 * The surfaces index.js reads its deck heights from, made as it makes them from the plan's parts
 * (`decks` in the slice: the plan's greens, its walkable decks before index.js adds the gangways'
 * and floats' ramps, the strips those name, the gangways and the floats), in its order.
 */
export function deckSurfaces(decks) {
  const plan = { greens: decks.greens, walkable: [...decks.walkable], strips: decks.strips, gangways: decks.gangways, floats: decks.floats };
  for (const {id,a,b,width} of plan.gangways) plan.walkable.push(boardingSurface(id+'-ramp',a,b,width));
  for (const fl of plan.floats) {
    const hx=Math.sin(fl.heading)*fl.length/2, hz=-Math.cos(fl.heading)*fl.length/2;
    const a=[fl.x-hx,fl.z-hz,fl.top], b=[fl.x+hx,fl.z+hz,fl.top];
    plan.walkable.push(boardingSurface(fl.id+'-float',a,b,fl.width));
  }
  const surfaces = plan.greens.map(bed => ({poly:bed.polygon, top:bed.top, bed}));
  for (const w of plan.walkable) {
    if (w.strip) {
      const s = plan.strips.find((q) => q.id === w.id);
      for (let i = 1; i < s.outer.length; i++) surfaces.push({ poly: [s.outer[i - 1], s.outer[i], s.inner[i], s.inner[i - 1]], top: Math.max(s.top[i - 1], s.top[i]) });
    } else surfaces.push({ poly:w.polygon, top:w.top, heightAt:w.heightAt });
  }
  return surfaces;
}

/** index.js deckHeight over those surfaces: "Top of the walkable deck at (x, z) (promenade strips, the Ferry decks, Pier 14, pier decks), or null." */
export function southDeckHeight(surfaces) {
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  const sbins = new Map(), scell = 32;
  for (const s of surfaces) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of s.poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    Object.assign(s, {minX: x0, maxX: x1, minZ: z0, maxZ: z1});
    for (let cx = Math.floor(x0 / scell); cx <= Math.floor(x1 / scell); cx++) for (let cz = Math.floor(z0 / scell); cz <= Math.floor(z1 / scell); cz++) {
      const k = key(cx, cz); if (!sbins.has(k)) sbins.set(k, []); sbins.get(k).push(s);
    }
  }
  const inPoly = (x, z, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
    return inside;
  };
  return function deckHeight(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    let best = null;
    for (const s of sbins.get(key(Math.floor(x / scell), Math.floor(z / scell))) ?? []) {
      let top;
      if (s.heightAt) top=s.heightAt(x,z);
      // A long pier can touch just a corner of this 32 m cell. Reject the
      // rest before testing its edges for each posed shoe vertex. Analytic
      // ramps and floats retain their own endpoint and rail tolerance.
      else if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && inPoly(x,z,s.poly)) {
        top=s.bed ? lawnHeight(s.bed,x,z) : s.top;
      }
      if (top != null) best=best===null ? top : Math.max(best,top);
    }
    return best;
  };
}

/** The slice's south waterfront decks (`decks`), as index.js answers deckHeight over them; null without them. */
export function makeSouthDeck(slice) {
  return slice?.decks ? southDeckHeight(deckSurfaces(slice.decks)) : null;
}

// ---------- Pier 39's entrance platforms (pier39/site.js) ----------

// (three.js MathUtils.lerp and clamp, as site.js calls them)
const lerp = (x, y, t) => (1 - t) * x + t * y;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// (marina-landmarks/geometry.js pointInRing)
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const ramp = [[-1470.42,-1427.55],[-1461.47,-1426.04],[-1461.10,-1428.90],[-1470.10,-1430.06]];
const [landing,lowEnd] = ramp;
const dx = lowEnd[0]-landing[0], dz = lowEnd[1]-landing[1];
const rampLift = (x,z) => lerp(.864, .18,
  clamp(((x-landing[0])*dx+(z-landing[1])*dz)/(dx*dx+dz*dz),0,1));
const platforms = [...grounds.stops.map(stop=>({...stop,lift:()=>stop.height})),{ring:ramp,lift:rampLift}];

/** site.js platformHeight, over the drawn ground the game hands Pier 39 (main.js `ground`, roadGround). */
export function pier39Platform(ground) {
  return (x,z) => {
    if(x< -1474||x> -1435||z< -1431||z> -1422)return null;
    for(const {ring,lift} of platforms)if(pointInRing(x,z,ring))return ground(x,z)+.225+lift(x,z);
    return null;
  };
}
