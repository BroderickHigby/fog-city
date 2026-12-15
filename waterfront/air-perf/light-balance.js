// A fixed number of spot lights in every draw of the city (air-perf 4, 2026-12-02).
//
// three builds one shader program for each material and each count of lights. The player's taxi has 3
// spot lights (two head beams and the tail's spill). At dusk (the default weather) a race puts Dax's car and
// the stand-in taxi among the scene's lights: 3 spot lights became 6 and then 8 within 4 s of Start race.
// Each change gave every material in view a new program, some 470 programs compiled and linked on the
// spot: the race start stood still for 6 to 13 s, on any machine (the link runs in the GPU process).
// Here the count never changes. Every vehicle spot light is registered (vehicle.js, taxi-lighting). Before
// each draw of the city:
//   - with fewer than `budget` of them lit and shown, dark stand-in lights (intensity 0) fill the count;
//   - with more, the ones furthest from the camera sit out that draw (they are shown again after it).
// Budget: 8 at High (the most a race shows, so High looks as before), 5 at Medium (the player's car and the
// nearest other car's beams), 3 at Low. A stand-in adds no light. Off (three counts the lights as before) with
// ?quality=cinema, ?trailer= and ?lightBalance=0. window.__airPerf.info().lightBalance has its counts.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';

const spots = new Set();
/** A vehicle's spot light joins the balance (call where the light is made). Returns the light. */
export function registerSpot(light) { if (light?.isSpotLight) spots.add(light); return light; }

export const BUDGET = { high: 8, medium: 5, low: 3 };

/** Which of `lit` (each { light, score }) sit out: all but the `budget` lowest scores (pure, for the spec). */
export function overBudget(lit, budget) {
  if (lit.length <= budget) return [];
  return lit.slice().sort((a, b) => a.score - b.score).slice(budget).map((e) => e.light);
}

/** `root` as renderer.compile reads it (three r186: traverse for the materials, traverseVisible for the lights), without its lights. */
export function withoutLights(root) {
  return { traverse: (visit) => root.traverse(visit), traverseVisible() {} };
}

export function lightBalanceAllowed(params) {
  return !pageQuality.cinema && !params.has('trailer') && params.get('lightBalance') !== '0';
}

export function installLightBalance({ renderer, scene, enabled = true, budget = BUDGET[pageQuality.level] ?? BUDGET.high }) {
  const stats = { on: false, budget, lit: 0, standIns: 0, satOut: 0, most: 0 };
  if (!enabled || !renderer || !scene) return stats;
  stats.on = true;
  const standIns = [];
  for (let i = 0; i < budget; i++) {
    const light = new T.SpotLight(0x000000, 0, 1, 0.3, 0, 2);
    light.name = 'air-perf:spot-stand-in';
    light.visible = false;
    light.position.set(0, -500, 0);
    standIns.push(light);
    scene.add(light);
  }
  const shown = (light) => { let o = light; for (; o.parent; o = o.parent) if (!o.visible) return false; return o === scene && o.visible; };
  const lit = [], hidden = [];
  function apply(camera) {
    lit.length = 0;
    const c = camera?.matrixWorld?.elements;
    for (const light of spots) {
      if (!shown(light)) continue;
      const e = light.matrixWorld.elements;
      // (nearest the camera first; a longer beam counts as nearer, so a head beam is kept before a tail spill)
      const d = c ? Math.hypot(e[12] - c[12], e[13] - c[13], e[14] - c[14]) : 0;
      lit.push({ light, score: d - 0.5 * (light.distance || 0) });
    }
    for (const light of overBudget(lit, budget)) { light.visible = false; hidden.push(light); }
    const need = Math.max(0, budget - lit.length);
    for (let i = 0; i < standIns.length; i++) standIns[i].visible = i < need;
    stats.lit = lit.length; stats.standIns = need; stats.satOut = hidden.length; stats.most = Math.max(stats.most, lit.length);
  }
  function restore() { for (const light of hidden) light.visible = true; hidden.length = 0; }
  // Every draw of the city goes through renderer.render (the picture, the wet road's mirror, the harbor's
  // mirror): the count is set for the outermost call and holds for the draws made inside it.
  const render = renderer.render;
  let depth = 0;
  renderer.render = function (sc, camera) {
    if (sc !== scene || depth > 0) return render.apply(this, arguments);
    depth++;
    apply(camera);
    try { return render.apply(this, arguments); } finally { restore(); depth--; }
  };
  // A compile ahead of a draw (the start's warm-up, the shader gate) must count the same lights as the draw.
  // A compile of some objects against the city (warm.js, the shader gate) counts the city's lights only.
  // three also counts the lights among the objects themselves: a second time when the object is in the
  // city already, and over the budget when it is not yet (a car warmed before it joins the scene brought
  // its two head beams: 10 spot lights instead of 8, so 10 programs nobody draws were built, and the next
  // shadow pass built every depth program again for that count; 2026-12-14). In the draw those lights take
  // a stand-in's place, so the count is the budget.
  const compile = renderer.compile;
  renderer.compile = function (sc, camera, target = null) {
    if ((target ?? sc) !== scene || depth > 0) return compile.apply(this, arguments);
    depth++;
    apply(camera);
    try { return target && sc !== target ? compile.call(this, withoutLights(sc), camera, target) : compile.apply(this, arguments); } finally { restore(); depth--; }
  };
  return stats;
}
