// Masonry uses a metrically scaled CC0 brick scan. Seats and paving use shader patterns.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

const PATTERNS = {
  // Keep the concrete radial aisles apparent when the individual rows fall below one pixel.
  seats: /* glsl */ `
    vec2 fw = max(fwidth(vBp), vec2(0.0001));
    bool bowl = vBp.y < 400.;
    float aislePeriod = bowl ? 12. : 14.;
    float center = bowl ? 7.5 : 0.7;
    float distanceToAisle = abs(fract((vBp.x - center) / aislePeriod + 0.5) - 0.5) * aislePeriod;
    float aisle = 1. - smoothstep(0.56 - fw.x, 0.7 + fw.x, distanceToAisle);
    vec3 concrete = vec3(.23,.215,.19);
    float tread = fract(vBp.y);
    float gap = smoothstep(.02 - fw.x, .08 + fw.x, abs(fract(vBp.x / .51 + .5) - .5));
    float fine = 1. - smoothstep(.24,.85,max(fw.x,fw.y));
    float shell = smoothstep(.27 - fw.y, .35 + fw.y, tread);
    vec3 row = mix(diffuseColor.rgb * .92, mix(concrete*.73,diffuseColor.rgb*(.65+.35*gap),shell),fine);
    if(bowl)row=mix(concrete*.85,row,smoothstep(14.,125.,length(vViewPosition)));
    diffuseColor.rgb = mix(row,concrete*(.86+.14*fine*(1.-shell)),aisle);
  `,
  // Square pavers, 0.6 m, from uv in metres (world x, z).
  paving: /* glsl */ `
    vec2 b = vBp / 0.6;
    vec2 cell = floor(b), f = fract(b), fw = max(fwidth(b), vec2(1e-4));
    float hb = fract(sin(dot(cell, vec2(41.31, 17.77))) * 23421.631);
    vec2 e = min(f, 1.0 - f);
    float m = smoothstep(0.025 - fw.x, 0.025 + fw.x, e.x) * smoothstep(0.025 - fw.y, 0.025 + fw.y, e.y);
    vec3 pat = mix(diffuseColor.rgb * 0.7, diffuseColor.rgb * (0.9 + 0.16 * hb), m);
    float detail = clamp(1.5 - 1.3 * max(fw.x, fw.y), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb * 0.95, pat, detail);
  `,
};

function patterned(kind, params) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, ...params });
  m.name = 'ballpark-' + kind;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBp = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PATTERNS[kind]);
  };
  m.customProgramCacheKey = () => m.name;
  return m;
}

export function masonryTextures() {
  const loader=new T.TextureLoader();
  const color=loader.load(new URL('./textures/brick-color.webp',import.meta.url).href);
  const normal=loader.load(new URL('./textures/brick-normal.webp',import.meta.url).href);
  color.colorSpace=T.SRGBColorSpace;
  for(const t of [color,normal]){
    t.wrapS=t.wrapT=T.RepeatWrapping;
    // Approximately forty courses in this full scan, each nominally three inches tall.
    t.repeat.set(1/3.05,1/3.05);
    t.anisotropy=roleAnisotropy('facade',8);
  }
  return [color,normal];
}

export function chairTexture(low) {
  const texture = new T.TextureLoader().load(new URL('./textures/folding-seats.webp', import.meta.url).href);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = T.RepeatWrapping;
  texture.anisotropy = roleAnisotropy('facade',low ? 4 : 8);
  return texture;
}

/** All ballpark materials, keyed as the part builders name them. */
export function createMaterials({ fieldTexture = null, signTexture = null, graphicsTexture = null, brickColor = null, brickNormal = null, chairMap = null } = {}) {
  const solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, name: 'ballpark-solid' });
  const steel = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, name: 'ballpark-steel' });
  const glass = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.23, name: 'ballpark-glass', envMapIntensity: 0.9 });
  const lamp = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, name: 'ballpark-lamp', emissive: 0xfff4dc, emissiveIntensity: 0 });
  const field = new T.MeshStandardMaterial({ map: fieldTexture, emissiveMap: fieldTexture, emissive: 0x000000, roughness: 0.92, metalness: 0, name: 'ballpark-field', color: fieldTexture ? 0xffffff : 0x4d7a3a });
  // The paving floor and the terrain lie 5 to 6 cm under the field: from the air the depth buffer cannot tell them apart.
  field.polygonOffset = true; field.polygonOffsetFactor = -4; field.polygonOffsetUnits = -8;
  const sign = new T.MeshStandardMaterial({ map: signTexture, roughness: 0.5, metalness: 0.1, name: 'ballpark-sign', emissive: 0xffffff, emissiveMap: signTexture, emissiveIntensity: 0, alphaTest: 0.45 });
  const rock = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, name: 'ballpark-rock' });
  const screen = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, name: 'ballpark-screen', emissive: 0xffffff, emissiveIntensity: 0.25 });
  const materials = {
    solid, steel, glass, lamp, field, sign, screen, rock,
    graphics: new T.MeshStandardMaterial({map: graphicsTexture, roughness:.64, metalness:.12, emissiveMap:graphicsTexture, emissive:0xffffff, emissiveIntensity:.08}),
    brick: new T.MeshStandardMaterial({name:'ballpark-brick', map:brickColor, normalMap:brickNormal, normalScale:new T.Vector2(.63,.63), roughness:.92, vertexColors:true}),
    chairs: new T.MeshStandardMaterial({ map: chairMap, vertexColors:true, roughness:.53, metalness:.12, side:T.DoubleSide, alphaTest:.45, alphaToCoverage:true }),
    seats: patterned('seats', { roughness: 0.7, metalness: 0 }),
    paving: patterned('paving', { roughness: 0.9, metalness: 0 }),
  };
  return materials;
}

/** Ease lamps, scoreboard and field glow toward a night level in 0..1 (the city's fcNight). */
export function applyNight(materials, night) {
  const on = Math.min(1, Math.max(0, (night - 0.3) / 0.45));
  materials.graphics.emissiveIntensity = .08 + .43 * on;
  materials.lamp.emissiveIntensity = 6.5 * on;
  materials.sign.emissiveIntensity = 0.15 + 0.85 * on;
  materials.screen.emissiveIntensity = 0.25 + 0.75 * on;
  // Floodlit field and seats: a lift of the base colour, not a light (no shader or shadow cost).
  // Game-night levels (2026-11-30, to the night photographs): the field is the brightest thing on the
  // waterfront, the concourse windows are lit and the brick stands in the wash of the street lamps.
  materials.field.emissive.setRGB(0.36 * on, 0.40 * on, 0.34 * on);
  materials.seats.emissive.setRGB(0.07 * on, 0.085 * on, 0.07 * on);
  materials.glass.emissive.setRGB(0.42 * on, 0.31 * on, 0.15 * on);
  if (materials.brick.emissiveMap !== materials.brick.map) { materials.brick.emissiveMap = materials.brick.map; materials.brick.needsUpdate = true; }
  materials.brick.emissive.setRGB(0.20 * on, 0.15 * on, 0.11 * on);
  materials.solid.emissive.setRGB(0.035 * on, 0.03 * on, 0.025 * on);
  return on;
}
