// Night-light plan, pure data (no three.js), so node specs can read it.
//
// - FLOODLIT: the landmarks lit at night in the real city, by the mesh names their models carry
//   (public/models/*.glb). A floodlight is a second, additive draw of the landmark's own mesh: a
//   warm wash strongest at the foot (lights stand on the ground and aim up), no real-time light.
// - lampPlan(roads): street-light positions along the city's streets (roads.json), one every
//   SPACING metres, alternate sides, at the kerb, with the street's height from its end nodes.
// - cellKey / LAMP_CELL: lamps are grouped in square cells so far cells cost no draw.
// - nightLevel(fcNight): the shared night uniform (src/render/materials.ts) to a light level.
// - LAMP_SOURCES / lampSource / HEAD_HALO: each street's kind of light (LED 3000 K, LED 4000 K, sodium) and the soft
//   halo round a far lamp head (dusk-lamps-windows).

/** Floodlit landmarks: model root node, meshes to light, colour (display hex), strength, falloff. */
export const FLOODLIT = Object.freeze([
  // Coit Tower (the game draws coit-telegraph-hill.glb in place of the registry's coit-tower.glb: waterfront/city/landmarks.js)
  // amber-white floods round the base light the whole fluted column (Commons night photographs).
  { id: 'coit-tower', root: 'coit_tower', meshes: ['twenty_four_flutes', 'belvedere_and_open_lantern', 'park_gallery'], color: '#ffb36b', strength: 0.95, foot: 1.0, crown: 0.55 },
  // Ferry Building: the clock tower glows warm white top to bottom; the arcade front a softer wash.
  // (ferry-bridge-look, 2026-12-01: the tower read as one clipped white shape. The night photographs show each stage
  // lit from the ledge below it, brightest at its foot and falling off upward, the cornices and openings dark: `bands`
  // are those ledges in metres above the tower mesh's foot (shaft base 18 m, quoin band 21.2, clock band 32.6,
  // window band 42.3, belfry floor 46.95, terrace 55.5, upper stage 62.1); a stage's top keeps `bandLow` of its foot.)
  // (retakes-v1, trailer editor on S28 at dusk: "the tower is still floodlit pure white with a bloom halo". The flood is an
  // added wash: at dusk it came on at 90 % over stone the sky still lights, so the tower clipped and its joints and clock
  // faces went (its west and north faces still have the low sun on them). `dusk`: the share of the flood's night strength while the sky is light (duskShare); full night is unchanged.)
  // (dusk-tower, 2026-12-02: at 0.09 the tower seen from the Ferry plaza at dusk, 60 to 130 m off, read dark charcoal. S28
  // sees it 650 m off, through 30 % of the lit dusk haze, which already makes the stone bright: there the flood clipped.
  // `dusk` is now the share near the tower and `duskFar` the share through haze (duskFloodShare, DUSK_HAZE).)
  { id: 'ferry-tower', root: 'ferry_building', meshes: ['tower'], color: '#ffe2b0', strength: 0.52, foot: 0.9, crown: 0.8,
    bands: [0, 3.2, 14.6, 24.3, 28.95, 37.5, 44.1], bandLow: 0.42, bandLength: 4.5, dusk: 0.5, duskFar: 0.09, duskColor: '#ffd09a' },
  { id: 'ferry-front', root: 'ferry_building', meshes: ['building'], color: '#ffd59a', strength: 0.28, foot: 1.0, crown: 0.35, dusk: 0.5 },
  // City Hall: not here. city-hall.glb and city-hall_far.glb carry their own light_tower_flood materials
  // (NightLights in src/render/lights.ts lights them); a second wash would double them.
  // Palace of Fine Arts: deep amber floods in the colonnades and under the rotunda.
  { id: 'palace-rotunda', root: 'palace_of_fine_arts', meshes: ['rotunda'], color: '#ffa756', strength: 0.95, foot: 1.0, crown: 0.45 },
  { id: 'palace-colonnades', root: 'palace_of_fine_arts', meshes: ['colonnades'], color: '#ffa756', strength: 0.7, foot: 1.0, crown: 0.4 },
  // Golden Gate Bridge: sodium-orange floods on the towers.
  // (bridge-look, 2026-12-03, owner: "fix the look of the golden gate bridge to look more realistic". The wash is added
  // on top of the tower steel's own uplight map (light_tower_flood). At 0.8 in a pale peach, nearly as strong at the
  // saddles as at the roadway, the towers read cream-yellow from Fort Point, and at dusk and blue hour they came on at
  // nine tenths under a sky that still lit them. The lamps stand at the roadway and the piers and aim up: now a deep
  // sodium orange that keeps the paint's colour, strongest low and fading to the saddles, and a fifth of its night
  // strength while the sky is light (`dusk`, as the Ferry tower).)
  { id: 'golden-gate-towers', root: 'golden_gate_bridge', meshes: ['towers'], color: '#ff8840', strength: 0.45, foot: 0.85, crown: 0.4, dusk: 0.2 },
  // its far proxy (one mesh for the whole bridge): a softer wash so the bridge still reads from the air
  { id: 'golden-gate-far', root: 'golden_gate_bridge', meshes: ['far_bridge'], color: '#ff8840', strength: 0.3, foot: 0.85, crown: 0.4, dusk: 0.2 },
  // Bay Bridge west span: The Bay Lights, white LEDs on the suspender cables, and pale tower floods.
  // (ferry-bridge-look: the night photographs show the cables as strings of light and the towers as dark steel with a
  // faint wash; at 3.2 and 0.12 the cables read as solid white bars and the towers as white posts. Now 1.6 (suspenders only: bay-bridge/bridge.js splitMainCables) and 0.035.)
  { id: 'bay-lights', root: 'bay_bridge_west', meshes: ['cables'], color: '#f2f6ff', strength: 1.6, foot: 1.0, crown: 1.0, sparkle: 1, points: 6000 },
  { id: 'bay-bridge-towers', root: 'bay_bridge_west', meshes: ['towers'], color: '#e8eeff', strength: 0.035, foot: 0.6, crown: 1.0 },
]);

/** Street kinds that get street lights (freeways and ramps have their own masts or none). */
export const LIT_KINDS = Object.freeze(['arterial', 'collector', 'residential', 'other']);
export const SPACING = 36;
export const LAMP_CELL = 400;
export const LAMP_HEIGHT = 7.5;

export const cellKey = (x, z) => `${Math.floor(x / LAMP_CELL)},${Math.floor(z / LAMP_CELL)}`;

/**
 * Street lights along every lit street: [{ x, y, z, cell, source }] with (x, z) at the kerb, y the
 * street height there (linear between the edge's end nodes along its length) and source the
 * LAMP_SOURCES index of the street's fittings.
 */
export function lampPlan(roads, { spacing = SPACING, kinds = LIT_KINDS } = {}) {
  const nodes = new Map();
  for (const n of Array.isArray(roads.nodes) ? roads.nodes : Object.values(roads.nodes)) nodes.set(n.id, n);
  const lamps = [];
  for (const e of roads.edges) {
    if (!kinds.includes(e.kind) || !e.points || e.points.length < 2) continue;
    const a = nodes.get(e.a), b = nodes.get(e.b);
    if (!a || !b || !Number.isFinite(a.y) || !Number.isFinite(b.y)) continue;
    const pts = e.points;
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (total < spacing * 0.6) continue;
    const half = (e.widthM ?? 10) / 2 + 0.6;
    // stable alternate-side pattern per edge (from its id), first lamp half a spacing in
    let side = hash(e.id) & 1 ? 1 : -1;
    const source = lampSource(e.id);
    let next = spacing / 2, run = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-6) continue;
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      while (next <= run + len) {
        const t = next - run;
        const s = next / total;
        const x = x0 + dx * t - dz * half * side, z = z0 + dz * t + dx * half * side;
        // grade along the street (dy per metre), so a pool lies on a hill street, not through it
        const grade = (b.y - a.y) / total;
        lamps.push({ x: +x.toFixed(2), y: +(a.y + (b.y - a.y) * s).toFixed(2), z: +z.toFixed(2), cell: cellKey(x, z),
          gx: +(dx * grade).toFixed(4), gz: +(dz * grade).toFixed(4), side, nx: -dz * side, nz: dx * side, source });
        side = -side;
        next += spacing;
      }
      run += len;
    }
  }
  return lamps;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * The light in a street lamp (dusk-lamps-windows, 2026-12-15). Every far head was one warm white, so a street of
 * lamps read as copies of one sprite. San Francisco's cobra heads went to LED in the city's conversion, most of them
 * warm 3000 K, stretches of earlier 4000 K fittings, and some high-pressure sodium still hangs on older poles. A
 * street segment keeps one kind (one era, one crew), so the source is picked per road edge, not per lamp.
 * `color`: the light's display hex (blackbody 3000 K and 4000 K, sodium's orange); `share`: of the city's streets.
 */
export const LAMP_SOURCES = Object.freeze([
  Object.freeze({ id: 'led-3000k', color: '#ffb46b', share: 0.58 }),
  Object.freeze({ id: 'led-4000k', color: '#ffd1a3', share: 0.28 }),
  Object.freeze({ id: 'sodium', color: '#ff9a3c', share: 0.14 }),
]);

/** The LAMP_SOURCES index of a road edge's lamps (stable: from the edge id). */
export function lampSource(edgeId) {
  // (the low bits set the lamps' side: take the source from other bits)
  const u = ((hash('src:' + String(edgeId)) >>> 8) % 10000) / 10000;
  let acc = 0;
  for (let i = 0; i < LAMP_SOURCES.length; i++) { acc += LAMP_SOURCES[i].share; if (u < acc) return i; }
  return LAMP_SOURCES.length - 1;
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** A display hex as linear [r, g, b] (what three's Color does with a hex). */
export function hexLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255));
}
export const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The far heads' old single colour: each source keeps its luminance, so the city's glow keeps its level. */
export const HEAD_COLOR = '#ffdcaa';
/** Linear colours of LAMP_SOURCES, each scaled to HEAD_COLOR's luminance: only the hue differs between them. */
export function sourceColors(sources = LAMP_SOURCES, reference = HEAD_COLOR) {
  const target = luminance(hexLinear(reference));
  return sources.map((s) => { const c = hexLinear(s.color), k = target / luminance(c); return c.map((v) => v * k); });
}

/**
 * The far lamp heads' halo: light scattered round each lens by the damp air (and the eye's own glare), a fixed angle
 * on screen, so a far lamp is a hot core in a soft glow instead of a lone dot. `angle`: the glow's radius (radians);
 * `lens`: its share of the core's level in clear air; `scatter`: the share added by the air on the way, times
 * tau * exp(-tau), the light scattered once and not lost again (tau the scene fog's exp2 depth, (distance * density)^2:
 * none in clear air, most at tau 1 in fog, fading as the fog swallows the lamp).
 */
export const HEAD_HALO = Object.freeze({ angle: 0.008, lens: 0.1, scatter: 0.55, falloff: 3.0, maxPx: 48 });

/**
 * One far head's brightness at a point of its sprite (the shader's rule, for the spec). q: squared radius in the
 * sprite (0 centre, 1 its edge); coreRatio: the sprite's radius over the old head's (>= 1); dist: metres; fog: the
 * scene's exp2 density. Returns { core, halo } before colour, level and the near fade.
 */
export function headGlow(q, coreRatio, dist, fog, halo = HEAD_HALO) {
  const far = smooth(150, 900, dist), k = 1.3 + (0.75 - 1.3) * far;
  const g = lampGlow(q, coreRatio, dist, fog, halo);
  return { core: g.core * k, halo: g.halo * (1 + (0.55 - 1) * far) * k };
}

/**
 * A lamp's soft core and halo at a point of its sprite, before colour, level and any distance weighting (lamp-glare:
 * the far heads and the roadside glare share it). The core is Beer-Lambert dimmed by the fog on the way, never below
 * 0.15 (a lamp in fog still shows where it is); the halo is the eye's glare plus the light the air scatters once.
 * The shader's nlGlow (GLOW_GLSL) is this function.
 */
export function lampGlow(q, coreRatio, dist, fog, halo = HEAD_HALO) {
  const r = q * coreRatio * coreRatio;
  const edge = 1 - smooth(0.55, 1, q);
  const d = dist * fog, tau = d * d, t = Math.exp(-tau), seen = Math.max(t, 0.15);
  const core = (Math.exp(-r * 9) + 0.25 * Math.exp(-r * 2.5)) * edge * seen;
  const h = (halo.lens * seen + halo.scatter * tau * t) * Math.exp(-Math.sqrt(Math.max(q, 0)) * halo.falloff) * edge;
  return { core, halo: h };
}

/**
 * GLSL of lampGlow: `vec2 nlGlow(q, coreRatio, dist, fog, halo)` returns (core, halo); `halo` is the uniform
 * (HEAD_HALO.angle, .lens, .scatter, .falloff). q: squared radius in the sprite (dot(c, c) of gl_PointCoord * 2 - 1).
 */
export const GLOW_GLSL = /* glsl */ `
vec2 nlGlow(float q, float coreRatio, float dist, float fog, vec4 halo) {
  // nothing reaches the sprite's edge: no disc, no square
  float edge = 1.0 - smoothstep(0.55, 1.0, q);
  float r = q * coreRatio * coreRatio;   // in the core's radius: a sprite wider than the core keeps the core's size
  float tau = dist * fog; tau *= tau;
  float t = exp(-tau), seen = max(t, 0.15);
  float core = (exp(-r * 9.0) + 0.25 * exp(-r * 2.5)) * edge * seen;
  // the halo: the eye's glare plus the light the air scatters once on the way (tau * t: none in clear air)
  float h = (halo.y * seen + halo.z * tau * t) * exp(-sqrt(q) * halo.w) * edge;
  return vec2(core, h);
}
`;

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Light level from the shared night uniform: off by day, partly on in fog, near full at dusk, full at night. */
export function nightLevel(night) {
  const n = Number.isFinite(night) ? night : 0;
  const t = Math.min(1, Math.max(0, (n - 0.5) / 0.45));
  return t * t * (3 - 2 * t);
}

/**
 * How far the sky has gone dark for a flood, from the shared night uniform: 0 at dusk (night 0.88 and under: the sky
 * still lights the stone), 1 at full night (0.98 and over). A flood with `dusk` shows that share of its strength at 0.
 */
export function duskShare(night) {
  const n = Number.isFinite(night) ? night : 0;
  const t = Math.min(1, Math.max(0, (n - 0.88) / 0.1));
  return t * t * (3 - 2 * t);
}

/**
 * The haze (the game's fog amount, 0..1, on the way from the camera to the lit surface) over which a flood's dusk share
 * goes from `dusk` (near) to `duskFar` (through haze). The dusk haze is lit by the sky, so a far landmark already looks
 * bright through it and a near-strength flood clips it; near, the stone is its own dark dusk colour and needs the flood.
 */
export const DUSK_HAZE = Object.freeze([0.06, 0.24]);

/** A flood's share of its night strength at dusk (duskShare 0) through `haze` of fog (the shader's rule, for the spec). */
export function duskFloodShare(spec, haze) {
  const near = spec?.dusk ?? 1, far = spec?.duskFar ?? near;
  const h = Number.isFinite(haze) ? haze : 0;
  const t = Math.min(1, Math.max(0, (h - DUSK_HAZE[0]) / (DUSK_HAZE[1] - DUSK_HAZE[0])));
  const k = t * t * (3 - 2 * t);
  return near * (1 - k) + far * k;
}
