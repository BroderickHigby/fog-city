// The game's green bike lanes as the drive draws them: waterfront/street-repairs lays them out
// (paint.mjs northboundBikeLane and donCheePocket: green stripes), index.js greenMesh makes them one
// mesh (paintGeometry: a quad a stripe, uv = metres across from the stripe's centre line, + toward the
// kerb, and along from its middle; `paintHalf` = half its width and length), and wear.mjs
// greenLaneMaterial wears them: paler along two wheel lines with the asphalt showing through in spots,
// darker toward the kerb and its drains, a mottled film, chipped edges, all from noise in world metres.
//
// RealityKit on visionOS has no custom shaders, so that shader is run here, texel by texel, over each
// stripe's own patch of one atlas (as road-wear.mjs does for the road wear): a colour picture (sRGB, no
// alpha) and an opacity picture (grey). The quads are the game's own: export-scene runs the game's
// addStreetRepairs and takes its green mesh.
//
// What a picture cannot carry: the shader looks at how far off the paint is (`far`, from the world
// point's `fwidth`): close up it shows the chips and the bare spots in full, far off a clean edge and
// fewer bare spots. A picture has one look: here the one the cab sees about 8 m ahead (GREEN_LOOK.footprint
// stands for `length(fwidth(w))` there: a pixel about 5 mm across and 4 cm along the road); the GPU's
// mips average it further off. The chips' edges are as soft as a texel (the shader's `fwidth(edge)`), and
// no two GPUs agree on `sin` of large numbers (road-wear.mjs srNoise).
import { srNoise, shelfPack, srgbByte } from './road-wear.mjs';

export const GREEN_LANE_SOURCE = 'waterfront/street-repairs (paint.mjs northboundBikeLane, donCheePocket; index.js greenMesh, paintGeometry; wear.mjs greenLaneMaterial)';
/** index.js greenMesh: its mesh's name and its material's (wear.mjs greenLaneMaterial). */
export const GREEN_MESH = /green bike lanes$/;
export const GREEN_MATERIAL = 'fc:bike-lane-green-worn';
/** index.js paintMesh: the street repairs' other paint (white lines, hatching, stencils, arrows, crosswalk, stop line, red kerbs), worn by the paint film. */
export const REPAIR_LINES = /^Embarcadero bike lines, buffer hatch and stencils/;
export const REPAIR_PAINT = 'fc:lane-paint';
/**
 * Metres a texel (the chips' noise runs at 1/9 m and 1/2.7 m, the bare spots' at 1/13 m), the shader's
 * `length(fwidth(w))` the picture is drawn at (about 8 m ahead of the cab), wear.mjs's roughness, the
 * atlas's width and the empty texels round each patch.
 */
export const GREEN_LOOK = Object.freeze({ texelM: 0.03, footprint: 0.04, roughness: 0.78, atlasWidth: 2048, gutter: 2 });

const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/**
 * wear.mjs greenLaneMaterial's shader at one point of a stripe (`half`, its colour, and `at(u, v)`: the
 * world x, z there): `u`, `v` its uv (metres across from the centre line, + toward the kerb, and along),
 * `aa` the shader's `fwidth(edge)` (metres a texel here). Returns the colour (linear) and alpha.
 */
export function greenTexel(q, u, v, aa) {
  const [wx, wz] = q.at(u, v);
  const x = u, hw = Math.max(q.half[0], 0.05);
  const far = smoothstep(0.01, 0.08, GREEN_LOOK.footprint);
  // Two wheel lines (cars drift over the paint): paler, grey asphalt shows through in spots.
  const k = (Math.abs(x) - 0.42 * hw) / (0.16 * hw), wheel = Math.exp(-k * k);
  const grain = srNoise(wx * 6.1, wz * 6.1) * 0.6 + srNoise(wx * 1.3 + 3, wz * 1.3 + 3) * 0.4;
  const scuff = wheel * (0.55 + 0.45 * srNoise(wx * 0.7 + 11, wz * 0.7 + 11));
  const asphalt = [0.075, 0.075, 0.08], paler = [1.3, 1.12, 1.22];
  let rgb = q.colour.map((c, i) => mix(c, c * paler[i] + 0.04, scuff * 0.85));
  const bare = smoothstep(0.32, 0.62, scuff * grain + 0.18 * srNoise(wx * 13, wz * 13));
  rgb = rgb.map((c, i) => mix(c, asphalt[i], bare * 0.85 * (1 - far * 0.6)));
  // Kerb side: darker grime and wet streaks toward the gutter and drains.
  const kerb = smoothstep(0.35 * hw, hw, x);
  const drain = smoothstep(0.6, 0.9, srNoise((wx + wz) * 0.045, 0));
  const grime = 1 - kerb * (0.22 + 0.35 * drain) * (0.6 + 0.4 * srNoise(wx * 2.2, wz * 2.2));
  // Mottled film, slow variation along the block.
  const film = 0.9 + 0.18 * srNoise(wx * 0.31 + 5, wz * 0.31 + 5) + 0.06 * (grain - 0.5);
  rgb = rgb.map((c) => c * grime * film);
  // Chipped edges: ragged near the sides, cleaner mid-lane.
  const edge = hw - Math.abs(x);
  const chip = srNoise(wx * 9, wz * 9) * 0.07 + srNoise(wx * 2.7, wz * 2.7) * 0.05;
  aa = Math.max(aa, 1e-4);
  const keep = mix(smoothstep(chip - aa, chip + aa, edge), smoothstep(0, 0.02, edge), far);
  return { rgb, a: keep * mix(0.95, 0.9, bare) };
}

/**
 * The stripes of the game's green mesh (index.js paintGeometry's geometry: four corners a stripe, uv in
 * the stripe's metres from its middle, `paintHalf`, colour), each read back as the shader sees it.
 */
export function greenStripes(geometry) {
  const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv'), col = geometry.getAttribute('color');
  const half = geometry.getAttribute('paintHalf'), index = geometry.getIndex();
  if (pos.count % 4 || index.count !== (pos.count / 4) * 6) throw new Error('the green mesh is no longer a quad a stripe');
  const out = [];
  for (let q = 0; q < pos.count / 4; q++) {
    const v0 = q * 4, hx = half.getX(v0), hy = half.getY(v0);
    const P = [0, 1, 2, 3].map((k) => [pos.getX(v0 + k), pos.getY(v0 + k), pos.getZ(v0 + k)]);
    const U = [0, 1, 2, 3].map((k) => [uv.getX(v0 + k), uv.getY(v0 + k)]);
    // (paintGeometry's corners run (-w, -mid), (w, -mid), (w, mid), (-w, mid) in uv; the world is affine in uv over a stripe)
    if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([a, b], k) => Math.abs(U[k][0] - a * hx) > 1e-4 || Math.abs(U[k][1] - b * hy) > 1e-4)) throw new Error("a green stripe's corners run otherwise now");
    const [p0, p1, , p3] = P;
    const at = (u, v) => {
      const s = (u + hx) / (2 * hx), t = (v + hy) / (2 * hy);
      return [p0[0] + (p1[0] - p0[0]) * s + (p3[0] - p0[0]) * t, p0[2] + (p1[2] - p0[2]) * s + (p3[2] - p0[2]) * t];
    };
    out.push({
      half: [hx, hy], at, corners: P, uv: U, colour: [col.getX(v0), col.getY(v0), col.getZ(v0)],
      centre: [(P[0][0] + P[2][0]) / 2, (P[0][2] + P[2][2]) / 2],
      indices: Array.from({ length: 6 }, (_, k) => index.getX(q * 6 + k) - v0),
    });
  }
  return out;
}

/**
 * The game's green mesh baked: `geometry` its geometry, `keep(x, z)` whether a stripe (by its centre)
 * is drawn. Returns the atlas (`width`, `height`, `colour` RGB bytes, `opacity` grey bytes, rows top
 * first) and the quads with the game's corners and winding and uvs into the atlas (origin bottom-left).
 */
export function bakeGreenLane(geometry, keep = () => true) {
  const stripes = greenStripes(geometry).filter((q) => keep(q.centre[0], q.centre[1]));
  const { atlasWidth: W, gutter: G, texelM: s } = GREEN_LOOK;
  const rects = stripes.map((q, i) => ({ i, w: Math.max(2, Math.ceil((2 * q.half[0]) / s)), h: Math.max(2, Math.ceil((2 * q.half[1]) / s)) }));
  const H = shelfPack(rects, W, G);
  const colour = new Uint8Array(W * H * 3), opacity = new Uint8Array(W * H);
  const quads = [];
  for (const r of rects) {
    const q = stripes[r.i], [hx, hy] = q.half;
    const du = (2 * hx) / r.w, dv = (2 * hy) / r.h;
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      const t = greenTexel(q, -hx + (i + 0.5) * du, -hy + (j + 0.5) * dv, du);
      const p = (r.y + j) * W + r.x + i;
      for (let c = 0; c < 3; c++) colour[p * 3 + c] = srgbByte(t.rgb[c]);
      opacity[p] = Math.round(Math.min(1, Math.max(0, t.a)) * 255);
    }
    // (the gutter takes the edge's colour, so the filtering at an edge keeps it; its opacity stays none)
    for (let j = -G; j < r.h + G; j++) for (let i = -G; i < r.w + G; i++) {
      if (i >= 0 && i < r.w && j >= 0 && j < r.h) continue;
      const from = (r.y + Math.min(r.h - 1, Math.max(0, j))) * W + r.x + Math.min(r.w - 1, Math.max(0, i)), to = (r.y + j) * W + r.x + i;
      for (let c = 0; c < 3; c++) colour[to * 3 + c] = colour[from * 3 + c];
    }
    const uvs = q.uv.flatMap(([u, v]) => [(r.x + ((u / hx + 1) / 2) * r.w) / W, 1 - (r.y + ((v / hy + 1) / 2) * r.h) / H]);
    quads.push({ positions: q.corners.flat(), uvs, indices: q.indices, stripe: q, rect: { x: r.x, y: r.y, w: r.w, h: r.h } });
  }
  return { width: W, height: H, colour, opacity, quads, stripes: stripes.length };
}
