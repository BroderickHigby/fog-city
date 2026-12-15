// Lit windows after dark for the generic city buildings (dusk-lamps-windows, 2026-12-15): which rooms are on as the
// sky darkens, what a block of windows averages to far away, and the colour of the light in a room. The building
// shader (materials.ts, BUILDING_FRAGMENT) pastes these lines into its window block, where h (the room's hash), id
// (its cell), office, shop, grid (grid.z: the facade's lit share), fcSeed and fcNight are in scope.
//
// - Turn-on: a home's room switches on at its own night level, between WINDOW_ON.from and WINDOW_ON.to (blue hour):
//   none by day, about half in the evening marine fog, most at dusk, all from blue hour. A weather change then lights
//   the city room by room instead of fading every room together. Offices and shops are lit already.
// - Far mean: where the window grid is finer than a pixel the shader blends a room's level into the facade's mean.
//   That mean was 0.14 x the lit share, a third of the rooms' own average (a fifth for shopfronts): a block went dark
//   with distance, a dark band between the near rooms and the far city's lit skyline. It is now the pattern's own
//   average (windowLitMean), with the share of homes switched on.
// - Colour: by room family, as the night room atlas (window-atlas-night.webp) has it: flats a warm white
//   (1, 0.75, 0.44 linear), offices near neutral (1, 0.96, 0.84). Far windows and shopfronts use these flat colours;
//   offices were lit as orange as homes, so a tower changed colour where its atlas rooms gave way.
// Pure: node and vitest read the numbers (tests/render/window-night.test.ts).

/** Night level (fcNight) over which homes switch on, one room at a time; `edge`: each room's own fade. */
export const WINDOW_ON = Object.freeze({ from: 0.2, to: 0.97, edge: 0.02 });

/**
 * The lit-room rule of BUILDING_FRAGMENT (materials.ts), as numbers: a shopfront room is lit at 0.75; a home's at
 * grid.z x (0.2 + 0.9 x cluster) (cluster uniform: mean 0.65 x grid.z); an office floor run at 0.03, or 0.82 when its
 * cluster hash passes 1 - 0.7 x grid.z. A lit room's level is uniform in 0.4..1 (mean 0.7), an office's x 0.47.
 */
export const WINDOW_RULE = Object.freeze({ shopShare: 0.75, homeBase: 0.2, homeSpread: 0.9, officeLow: 0.03, officeHigh: 0.82, officeRun: 0.7, levelLow: 0.4, office: 0.47 });

/** Share of homes switched on at night level `night` (rooms' thresholds uniform over WINDOW_ON). */
export function homesOn(night: number): number {
  const n = Number.isFinite(night) ? night : 0;
  return Math.min(1, Math.max(0, (n - WINDOW_ON.from) / (WINDOW_ON.to - WINDOW_ON.from)));
}

/** Mean lit level of a facade's rooms (what the far blend shows): kind, its lit share grid.z, and the night level. */
export function windowLitMean(kind: "shop" | "office" | "home", litShare: number, night: number): number {
  const r = WINDOW_RULE, level = (r.levelLow + 1) / 2;
  if (kind === "shop") return r.shopShare * level;
  if (kind === "office") return (r.officeLow + (r.officeHigh - r.officeLow) * r.officeRun * litShare) * level * r.office;
  return litShare * (r.homeBase + r.homeSpread / 2) * level * homesOn(night);
}

const f = (x: number) => x.toFixed(4);
const v3 = (c: readonly number[]) => `vec3( ${c.map(f).join(", ")} )`;

export interface WindowLight { readonly id: string; readonly color: readonly number[]; readonly share: number }

/** Light colours (linear) by room family, with the share of `tone` (the room's hash) each takes, warmest last. */
export const WINDOW_LIGHT: Readonly<Record<"home" | "office", readonly WindowLight[]>> = Object.freeze({
  home: Object.freeze([
    Object.freeze({ id: "screen-cool", color: Object.freeze([0.8, 0.88, 1.0]), share: 0.12 }),
    Object.freeze({ id: "warm-white", color: Object.freeze([1.0, 0.84, 0.6]), share: 0.18 }),
    Object.freeze({ id: "lamp-warm", color: Object.freeze([1.0, 0.74, 0.44]), share: 0.7 }),
  ]),
  office: Object.freeze([
    Object.freeze({ id: "panel-cool", color: Object.freeze([0.84, 0.92, 1.0]), share: 0.2 }),
    Object.freeze({ id: "neutral", color: Object.freeze([1.0, 0.95, 0.82]), share: 0.66 }),
    Object.freeze({ id: "warm", color: Object.freeze([1.0, 0.78, 0.5]), share: 0.14 }),
  ]),
});

/** GLSL: the turn-on, right after `float litLevel = ...;`. */
export const WINDOW_TURN_ON_GLSL = /* glsl */ `
    // (dusk-lamps-windows, render/window-night.ts) a home's room switches on at its own night level; offices and shops are lit already
    float fcOnAt = ( office || shop ) ? 0.0 : mix( ${f(WINDOW_ON.from)}, ${f(WINDOW_ON.to)}, fcHash( id * 2.9 + vec2( 5.7, fcSeed * 17.0 ) ) );
    litLevel *= smoothstep( fcOnAt - ${f(WINDOW_ON.edge)}, fcOnAt + ${f(WINDOW_ON.edge)}, fcNight );`;

/** GLSL expression: the facade's mean lit level (windowLitMean) for the far blend. */
export const WINDOW_LIT_MEAN_GLSL = (() => {
  const r = WINDOW_RULE, level = (r.levelLow + 1) / 2;
  const shop = f(r.shopShare * level);
  const office = `${f(r.officeLow * level * r.office)} + ${f((r.officeHigh - r.officeLow) * r.officeRun * level * r.office)} * grid.z`;
  const home = `${f((r.homeBase + r.homeSpread / 2) * level)} * grid.z * clamp( ( fcNight - ${f(WINDOW_ON.from)} ) / ${f(WINDOW_ON.to - WINDOW_ON.from)}, 0.0, 1.0 )`;
  return `( shop ? ${shop} : ( office ? ${office} : ${home} ) )`;
})();

/** GLSL expression: the room's light colour from its tone hash, by family (shops keep their own line after it). */
const pick = (list: readonly WindowLight[]) => {
  // tone above 1 - share(first) takes the first, then the next band down, the rest the last
  const a = 1 - list[0]!.share, b = a - list[1]!.share;
  return `( tone > ${f(a)} ? ${v3(list[0]!.color)} : ( tone > ${f(b)} ? ${v3(list[1]!.color)} : ${v3(list[2]!.color)} ) )`;
};
export const WINDOW_LIGHT_GLSL = `( office ? ${pick(WINDOW_LIGHT.office)} : ${pick(WINDOW_LIGHT.home)} )`;
