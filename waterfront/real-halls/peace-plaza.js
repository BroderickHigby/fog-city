// Draws Japantown's Peace Plaza (peace-plaza.mjs): the stone paving with its half circles, the stairs and wall over
// Geary Boulevard, planters, lanterns, the obelisk, benches and flagpoles. Two draws.
import * as T from 'three';
import { SculptureKit } from '../public-art/sculpture-kit.js';
import { DEEP, HALF, LANTERNS, LEVEL, OBELISK, PLANTERS, STAIRS, TUBS, WALLS, WALL_TOP, onStairs, plazaAt, plazaHeight } from './peace-plaza.mjs';

const STEP = 2;

/** The paving as one sheet, `uv` in meters of the plaza's own frame. */
export function pavingGeometry(ground) {
  const lines = (from, to, extra) => [...new Set([...Array.from({ length: Math.ceil((to - from) / STEP) }, (_, i) => from + i * STEP), to, ...extra])].sort((a, b) => a - b);
  const S = lines(-HALF, HALF, [STAIRS.s0, STAIRS.s1]), Z = lines(0, DEEP, [STAIRS.t0]);
  const position = [], uv = [], index = [];
  for (const t of Z) for (const s of S) {
    const inner = onStairs(s, t - 0.01) ? LEVEL : plazaHeight(s, t, ground), [x, z] = plazaAt(s, t);
    position.push(x, inner, z); uv.push(s, t);
  }
  for (let j = 0; j + 1 < Z.length; j++) for (let i = 0; i + 1 < S.length; i++) {
    if (S[i] >= STAIRS.s0 && S[i + 1] <= STAIRS.s1 && Z[j] >= STAIRS.t0) continue;
    const a = j * S.length + i, b = a + 1, c = a + S.length, d = c + 1;
    index.push(a, c, b, b, c, d);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}

/** Pale stone in rose, gray, sand and green; half circles spread from the obelisk toward the plaza. */
function pavingMaterial() {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, envMapIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.defines = { USE_UV: '' };
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = `float plazaHash(vec2 p){ p=mod(p,vec2(157.)); return fract(sin(dot(p,vec2(12.9898,78.233)))*4375.5453); }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 at=vUv, from=at-vec2(0.,4.4); float reach=length(from), ring=floor(reach/1.6);
        float round_=step(reach,14.4)*step(0.,from.y);
        vec2 slab=vec2(.62,.41), cell=at/slab; cell.x+=mod(floor(cell.y),2.)*.5;
        vec2 fan=vec2(atan(from.x,max(from.y,.001))*max(ring,1.)*3.,reach/.8);
        vec2 unit=mix(cell,fan,round_), size=mix(slab,vec2(.55,.8),round_);
        vec2 wide=fwidth(at)/size+1e-4, edge=min(fract(unit),1.-fract(unit));
        float close=1.-smoothstep(.12,.4,max(wide.x,wide.y));
        float joint=(1.-min(smoothstep(.0,.018+wide.x,edge.x),smoothstep(.0,.022+wide.y,edge.y)))*close;
        float pick_=plazaHash(floor(unit)+round_*37.);
        vec3 rose=vec3(.47,.36,.32), gray=vec3(.40,.40,.39), sand=vec3(.50,.45,.37), sage=vec3(.36,.39,.34);
        vec3 one=pick_<.34?gray:pick_<.62?sand:pick_<.86?rose:sage;
        vec3 mean_=vec3(.44,.40,.36);
        vec3 band=mod(ring,3.)<.5?rose:mod(ring,3.)<1.5?sand:gray;
        vec3 stone=mix(mix(mean_,one,close*.6+.05),mix(band,one,.35*close),round_);
        stone*=.94+.12*plazaHash(floor(unit)+7.)*close;
        // Broad bands of darker stone across the plaza, five meters apart.
        float across=(1.-round_)*(1.-smoothstep(.28,.32+fwidth(at.y),abs(mod(at.y+2.5,5.)-2.5)));
        stone=mix(stone,vec3(.30,.29,.28),across*.7);
        stone=mix(vec3(dot(stone,vec3(.3,.5,.2))),stone,1.15)*.62;
        diffuseColor.rgb=mix(stone,vec3(.13,.12,.11),joint*.5);`);
  };
  m.customProgramCacheKey = () => 'peace-plaza-paving';
  return m;
}

export function plazaFurnitureGeometry(ground) {
  const k = new SculptureKit(false), stone = 0xb9b2a4, cap = 0xd0c9ba, slate = 0x5d6262, iron = 0x3a3f3d, soil = 0x4a3a2c, wood = 0x7a5a3c, tile = 0x6f4a3c, concrete = 0xb7b1a5;
  const turn = Math.atan2(0.15818, 0.98741);
  const at = (s, t, y) => { const [x, z] = plazaAt(s, t); return [x, LEVEL + y, z]; };
  const box = (s, t, y, a, h, b, color) => k.box(at(s, t, y), [a, h, b], color, [0, turn, 0]);
  const drum = (s, t, y, r0, r1, h, color, sides = 14) => k.add(new T.CylinderGeometry(r1, r0, h, sides), color, at(s, t, y));

  for (const p of PLANTERS) {
    box(p.s, p.t, p.h / 2 - 0.2, p.a * 2, p.h + 0.4, p.b * 2, p.plant === 'pine' ? slate : stone);
    box(p.s, p.t, p.h + 0.03, p.a * 2 + 0.12, 0.08, p.b * 2 + 0.12, cap);
    box(p.s, p.t, p.h + 0.09, p.a * 2 - 0.4, 0.06, p.b * 2 - 0.4, soil);
    // Low shrubs along the bed.
    const n = Math.round(p.b * 1.3);
    for (let i = 0; i < n; i++) {
      const t = p.t - p.b + (i + 0.5) * 2 * p.b / n, d = ((i * 7919) % 13) / 13 - 0.5;
      k.ellipsoid(at(p.s + d * (p.a - 0.4), t, p.h + 0.26), [0.45, 0.3 + 0.1 * d, 0.5], [0x47592f, 0x52683a, 0x3d5030][i % 3]);
    }
  }
  for (const [s, t, r] of TUBS) {
    drum(s, t, 0.35, r * 0.86, r, 0.74, concrete, 18); drum(s, t, 0.73, r * 0.88, r * 0.88, 0.05, soil, 18);
    k.ellipsoid(at(s, t, 1.05), [r * 0.75, 0.5, r * 0.75], 0x4c6136);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; k.ellipsoid(at(s + Math.cos(a) * r * 0.5, t + Math.sin(a) * r * 0.5, 0.95), [0.36, 0.3, 0.36], 0x5a7040); }
  }
  // Benches of wood by the round planters and between the plum trees.
  for (const [s, t, along] of [[10.4, 40, 's'], [10.6, 34.6, 's'], [-11, 19.5, 's'], [11, 19.5, 's'], [-14.6, 30, 't'], [-14.6, 34, 't']]) {
    const [a, b] = along === 's' ? [2.2, 0.5] : [0.5, 2.2];
    box(s, t, 0.46, a, 0.08, b, wood);
    for (const d of [-0.8, 0.8]) box(s + (along === 's' ? d : 0), t + (along === 's' ? 0 : d), 0.2, along === 's' ? 0.14 : 0.4, 0.44, along === 's' ? 0.4 : 0.14, concrete);
  }
  // The obelisk with its bronze panels, a plaque behind it, and three lamp posts with disks on each side.
  box(0, OBELISK.t, 0.12, 1.7, 0.34, 1.7, slate);
  k.add(new T.CylinderGeometry(0.42, 0.62, OBELISK.h, 4), 0x8d8a83, at(0, OBELISK.t, OBELISK.h / 2 + 0.25), [0, turn + Math.PI / 4, 0]);
  k.add(new T.ConeGeometry(0.42, 0.45, 4), 0x8d8a83, at(0, OBELISK.t, OBELISK.h + 0.47), [0, turn + Math.PI / 4, 0]);
  for (const d of [-1, 1]) box(0, OBELISK.t + d * 0.43, 1.35, 0.6, 1, 0.1, 0x5b4630);
  box(0, OBELISK.t + 2.4, 0.4, 1.8, 0.8, 0.5, slate);
  for (const side of [-1, 1]) for (const d of [4, 6.6, 9.2]) {
    k.rod(at(side * d, 4, 0), at(side * d, 4, 4.4), 0.06, iron);
    for (const y of [3.2, 3.75, 4.3]) drum(side * d, 4, y, 0.34, 0.34, 0.06, 0xd9d4c6);
  }
  // Lanterns after the stone kind: a foot, a post, a lit box and a wide hat.
  for (const [s, t] of LANTERNS) {
    drum(s, t, 0.08, 0.36, 0.3, 0.2, iron, 6); drum(s, t, 0.85, 0.09, 0.09, 1.4, iron, 8);
    drum(s, t, 1.62, 0.16, 0.3, 0.16, iron, 6); drum(s, t, 1.9, 0.22, 0.22, 0.42, 0xf0dcae, 6);
    drum(s, t, 2.2, 0.48, 0.1, 0.24, iron, 6); k.ellipsoid(at(s, t, 2.37), [0.07, 0.1, 0.07], iron);
  }
  // The wall over Geary Boulevard with its cap and lanterns, and the stairs between their cheeks.
  const foot = Math.min(...[-HALF, 0, HALF].map((s) => ground(...plazaAt(s, DEEP + 0.5)))) - 0.8 - LEVEL, top = WALL_TOP - LEVEL;
  WALLS.forEach(([s0, s1, t0, t1], i) => {
    const s = (s0 + s1) / 2, t = (t0 + t1) / 2;
    box(s, t, (foot + top) / 2, s1 - s0, top - foot, t1 - t0, i === 1 ? tile : concrete);
    box(s, t, top + 0.05, s1 - s0 + 0.16, 0.12, t1 - t0 + 0.16, cap);
  });
  for (let s = -HALF + 3; s < STAIRS.s0 - 1; s += 6.4) { drum(s, DEEP - 0.2, top + 0.3, 0.16, 0.2, 0.4, 0xf0dcae, 6); drum(s, DEEP - 0.2, top + 0.6, 0.4, 0.08, 0.2, iron, 6); }
  const low = plazaHeight((STAIRS.s0 + STAIRS.s1) / 2, DEEP, ground) - LEVEL, steps = Math.max(4, Math.round(-low / 0.155)), run = (DEEP - STAIRS.t0) / steps;
  for (let i = 0; i < steps; i++) box((STAIRS.s0 + STAIRS.s1) / 2, STAIRS.t0 + (i + 0.5) * run, low * i / steps - 1.5, STAIRS.s1 - STAIRS.s0, 3, run + 0.02, i % 2 ? concrete : cap);
  // The gate of red tile at the head of the stairs, and three flagpoles beside it.
  for (const s of [STAIRS.s0 - 0.2, STAIRS.s1 + 0.2]) box(s, STAIRS.t0 - 0.5, 1.6, 0.7, 3.4, 0.7, tile);
  box((STAIRS.s0 + STAIRS.s1) / 2, STAIRS.t0 - 0.5, 3.45, STAIRS.s1 - STAIRS.s0 + 2, 0.4, 0.9, tile);
  for (const [i, s] of [21, 22.2, 23.4].entries()) { k.rod(at(s, 52.5, 0), at(s, 52.5, 9 - i * 0.3), 0.055, 0xc9c9c4, 0.035); k.ellipsoid(at(s, 52.5, 9.05 - i * 0.3), [0.09, 0.09, 0.09], 0xc2a55a); }
  // Boulders kept from the first pool, by the pagoda.
  for (const [s, t, r] of [[-16.4, 38.2, 0.8], [-17.6, 40.4, 0.55], [-3.6, 49.6, 0.7], [-15.8, 49.4, 0.62], [-17.4, 47.6, 0.9]]) k.add(new T.IcosahedronGeometry(r, 1), 0x77766f, at(s, t, r * 0.35), [r, r * 3, 0], [1.2, 0.8, 1]);
  return k.finish();
}

export function addPeacePlaza(parent, ground, material) {
  const paving = new T.Mesh(pavingGeometry(ground), pavingMaterial()), things = new T.Mesh(plazaFurnitureGeometry(ground), material);
  paving.name = 'Peace Plaza paving'; things.name = 'Peace Plaza planters, lanterns and stairs';
  parent.add(paving, things);
}
