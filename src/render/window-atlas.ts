// Optional window interiors for generic city buildings: one rendered room per window, from a
// shared 8 x 8 atlas (day albedo, night emissive, depth). The procedural window grid, frames,
// sash bars and lit-window pattern of materials.ts stay authoritative; a missing or failed
// atlas leaves the building materials untouched.
//
// Sheets (public/textures/facades/, described by window-atlas.json):
//   window-atlas-day.webp     sRGB    the room by day; replaces the flat glass colour
//   window-atlas-night.webp   sRGB    the lit room; replaces the flat lit-window colour
//   window-atlas-depth.webp   linear  one channel, 1024 px: depth behind the glass / 8 m; drives the reveal
//   window-atlas-day-1k.webp, window-atlas-night-1k.webp     1024 px copies for the low tier
// A cell holds its nominal opening (rows 0-3: 1.30 m x 1.70 m, rows 4-7: 1.30 m x 2.40 m) in its central
// 87.5 % and real picture in the guard band around it, so the parallax shift and the mip filter never
// read the next cell. Every night cell is a lit room: fcLit (materials.ts) decides which windows are dark.
import * as THREE from "three";
import type { SharedMaterials } from "./materials.ts";
import { isGpuMaterialsEnabled } from "./node-materials.ts";

export const WINDOW_ATLAS_ROOT = "textures/facades/";
/** High tier: 2048 px day and night sheets and a 1024 px one-channel depth sheet. */
export const WINDOW_ATLAS_FILES = ["window-atlas-day.webp", "window-atlas-night.webp", "window-atlas-depth.webp"] as const;
/** Low tier: 1024 px day and night sheets, no depth sheet, no reveal. */
export const WINDOW_ATLAS_FILES_LOW = ["window-atlas-day-1k.webp", "window-atlas-night-1k.webp"] as const;
/** Mean linear colour of the night sheet (window-atlas.json mean.nightLitLinear). Every cell is a lit room. */
export const WINDOW_ATLAS_NIGHT_LIT_MEAN = [0.2512, 0.2003, 0.1392] as const;
/** Mean linear luminance of a lit room at night (before fcLit and the 1.1 of BUILDING_EMISSIVE). The flat colour it replaces is 0.72; ACES clips the lamps, so 0.92 gives the same shown brightness. */
export const WINDOW_ATLAS_LIT_LUMINANCE = 0.92;
/** Daylight transmission of the glass: the room is seen through it; a sky veil is added over it. */
export const WINDOW_ATLAS_GLASS_TRANSMISSION = 0.85;
/** Linear search steps of the reveal. 0 = flat cell, no depth sheet read. */
export const WINDOW_ATLAS_STEPS = 6;

type BuildingMaterials = Pick<SharedMaterials, "building" | "buildingFlat">;
/** A Blob is a small copy of the sheet: it is worn as it is, and changed for the whole one later (waterfront/load-time/small-pictures.mjs). */
type BytesProvider = (path: string) => Promise<Uint8Array | Blob>;
type Atlas = { day: THREE.Texture; night: THREE.Texture; depth: THREE.Texture | null };

export interface WindowAtlasResult { loaded: boolean; disposed: boolean; }
export interface WindowAtlas {
  /** Resolves even if the files are unavailable. Never rejects a scene's startup. */
  readonly ready: Promise<WindowAtlasResult>;
  readonly state: "loading" | "ready" | "failed" | "disposed";
  dispose(): void;
}

/**
 * FC_ATLAS_CELL_PX: a room's side on the sheet. FC_ATLAS_MEAN_LOD: the mip level where a room is one texel, its mean colour.
 * cellPx null: read from the sheets that are worn now (a small copy of a sheet can come first).
 */
const CELL = (cellPx: number | null) => cellPx === null ? /* glsl */ `
#define FC_ATLAS_CELL_PX ( float( textureSize( fcWindowDay, 0 ).x ) / FC_ATLAS_CELLS )
#define FC_ATLAS_MEAN_LOD log2( float( textureSize( fcWindowNight, 0 ).x ) / FC_ATLAS_CELLS )` : /* glsl */ `
const float FC_ATLAS_CELL_PX = ${cellPx.toFixed(1)};
const float FC_ATLAS_MEAN_LOD = ${Math.log2(cellPx).toFixed(1)};`;
const PARS = (steps: number, cellPx: number | null) => /* glsl */ `
#define FC_HAS_WINDOW_ATLAS
#define FC_WINDOW_ATLAS_STEPS ${steps}
uniform sampler2D fcWindowDay;
uniform sampler2D fcWindowNight;
#if FC_WINDOW_ATLAS_STEPS > 0
uniform sampler2D fcWindowDepth;
#endif
uniform float fcWindowNightGain;
vec3 fcAtlasNight = vec3( 0.0 );
vec3 fcAtlasSpill = vec3( 0.0 );
float fcAtlasMix = 0.0;
float fcAtlasOn = 0.0;
const float FC_ATLAS_CELLS = 8.0;${CELL(cellPx)}
const float FC_ATLAS_GUARD = 0.0625;          // 16 px of a 256 px cell on every side
const float FC_ATLAS_TRANSMISSION = ${WINDOW_ATLAS_GLASS_TRANSMISSION.toFixed(3)};
const vec2 FC_ATLAS_EYE = vec2( 0.0, -0.147 ); // tangent of the baked view: the eye is 1.10 m below the window centre at 7.5 m
// Which room: columns step by 3 and 5 so no window repeats its neighbour; the row is the room
// family (0-3 flats, 4-5 offices, 6 stairs and closed blinds, 7 stock rooms and lofts).
vec2 fcAtlasCell( vec2 id, float family, float seed ) {
  float pick = fcHash( id * 0.731 + vec2( seed * 53.0, 11.7 + seed * 7.0 ) );
  float pick2 = fcHash( id * 1.377 + vec2( 3.1 + seed * 19.0, seed * 91.0 ) );
  float col = mod( 3.0 * id.x + 5.0 * id.y + floor( seed * 8.0 ) + step( 0.5, pick2 ), FC_ATLAS_CELLS );
  float row = floor( pick * 4.0 );                                       // flats
  if ( family > 3.5 || ( family > 0.5 && family < 1.5 ) ) row = 4.0 + floor( pick * 2.0 );   // offices
  else if ( family > 1.5 && family < 2.5 ) row = pick < 0.68 ? 7.0 : 5.0;                    // brick: stock rooms, lofts
  if ( pick2 > 0.93 ) row = 6.0;                                         // a stair, a corridor, a closed blind
  return vec2( col, row );
}
// The opening a row was baked for, in metres: rows 0-3 flats 1.30 x 1.70, rows 4-7 offices, stairs, stock rooms 1.30 x 2.40.
vec2 fcAtlasNominal( float row ) { return row > 3.5 ? vec2( 1.30, 2.40 ) : vec2( 1.30, 1.70 ); }
// Cell (col, row from the top) and position in the opening -> atlas uv. pane 0..1 is the nominal opening; values a
// little outside it read the guard band. The sheets are flipped once at decode, so v runs up. Past mip 5 the lookup
// closes in on the cell centre.
vec2 fcAtlasUv( vec2 cell, vec2 pane, float lod ) {
  float edge = max( 0.5 * exp2( ceil( max( lod, 0.0 ) ) ) / FC_ATLAS_CELL_PX, 0.004 );
  vec2 q = clamp( FC_ATLAS_GUARD + pane * ( 1.0 - 2.0 * FC_ATLAS_GUARD ), vec2( min( edge, 0.5 ) ), vec2( 1.0 - min( edge, 0.5 ) ) );
  return vec2( cell.x + q.x, FC_ATLAS_CELLS - 1.0 - cell.y + q.y ) / FC_ATLAS_CELLS;
}
`;

// Runs inside the window block of BUILDING_FRAGMENT, where id, f, win, fw, far, settled, shop, shift, eye, wallNormal, frame,
// litLevel, fcSeed and fcFamily are in scope. It replaces the flat glass colour before the reveal shade and the sash
// bars are drawn over it.
const DAY = /* glsl */ `
    if ( !shop && far < 0.985 ) {
      vec2 fcCell = fcAtlasCell( id, fcFamily, fcSeed );
      vec2 fcOpen = max( win.yw - win.xz, vec2( 0.05 ) );
      // The cell's mean colour (one texel at the top mip). Far windows and the jamb spill use it, so a window
      // keeps its own colour and level as the cab comes near; it does not jump from a flat colour to a room.
      vec3 fcMeanNight = textureLod( fcWindowNight, vec2( fcCell.x + 0.5, FC_ATLAS_CELLS - 0.5 - fcCell.y ) / FC_ATLAS_CELLS, FC_ATLAS_MEAN_LOD ).rgb;
      fcAtlasOn = 1.0 - smoothstep( 0.9, 0.985, far );
      fcAtlasMix = ( 1.0 - smoothstep( 0.45, 0.985, far ) ) * ( 1.0 - settled );   // a tower's panes share a tone from afar
      fcAtlasNight = fcMeanNight;
      fcAtlasSpill = fcMeanNight * 0.15 * litLevel * frame;
      if ( fcAtlasMix > 0.004 ) {
        // Keep the room's proportions. The row says which opening it was baked for. A different opening shows
        // more or less of the cell: from 80 % of it (room scale 1.25) to 114 % (into the guard band, which holds
        // real picture). Only past that range is the room stretched.
        vec2 fcNom = fcAtlasNominal( fcCell.y );
        vec2 fcOpenM = fcOpen * cell;
        float fcAspect = ( fcOpenM.x / max( fcOpenM.y, 0.05 ) ) / ( fcNom.x / fcNom.y );
        vec2 fcSpan;
        fcSpan.x = clamp( sqrt( fcAspect ), 0.8, 1.14 );
        fcSpan.y = clamp( fcSpan.x / fcAspect, 0.8, 1.14 );
        fcSpan.x = clamp( fcSpan.y * fcAspect, 0.8, 1.14 );
        vec2 fcPane = 0.5 + ( ( f - win.xz ) / fcOpen - 0.5 ) * fcSpan;   // 0..1 across the nominal opening, not shifted
        vec2 fcPaneDx = dFdx( vFcUv / cell ) / fcOpen * fcSpan, fcPaneDy = dFdy( vFcUv / cell ) / fcOpen * fcSpan;
        float fcTexel = ( 1.0 - 2.0 * FC_ATLAS_GUARD ) * FC_ATLAS_CELL_PX;
        float fcLod = log2( max( length( fcPaneDx ), length( fcPaneDy ) ) * fcTexel + 1e-6 );
        vec2 fcP = clamp( fcPane, vec2( -0.07 ), vec2( 1.07 ) );
        #if FC_WINDOW_ATLAS_STEPS > 0
        if ( far < 0.7 ) {
          // Reveal: march from the glass into the room. Depth is squeezed (1 - exp( -z / 1.5 m )) so the
          // blinds, the sill and the lamp by the window part from the back wall; the whole travel is
          // bounded by the guard band, so it is a depth cue, not a true room.
          vec2 fcView = shift - ( FC_ATLAS_EYE - ( fcP - 0.5 ) * fcNom / 7.5 );
          float fcRoomLeft = 1.0 - 0.75 * smoothstep( 1.0, 1.14, max( fcSpan.x, fcSpan.y ) );   // less travel when the guard band is on show
          vec2 fcS = clamp( fcView * 0.075, vec2( -FC_ATLAS_GUARD * 1.1 ), vec2( FC_ATLAS_GUARD * 1.1 ) ) * ( 1.0 - smoothstep( 0.25, 0.7, far ) ) * fcRoomLeft;
          float fcStep = 1.0 / float( FC_WINDOW_ATLAS_STEPS );
          float fcPrevGap = 0.0, fcHit = 1.0;
          for ( int i = 1; i <= FC_WINDOW_ATLAS_STEPS; i++ ) {
            float t = float( i ) * fcStep;
            float z = 1.0 - exp( -textureLod( fcWindowDepth, fcAtlasUv( fcCell, fcP - fcS * t, fcLod ), max( fcLod - 1.0, 0.0 ) ).r * 5.333 );
            float gap = z - t;
            if ( gap <= 0.0 ) { fcHit = t - fcStep * gap / min( gap - fcPrevGap, -1e-4 ); break; }
            fcPrevGap = gap;
          }
          fcP -= fcS * clamp( fcHit, 0.0, 1.0 );
        }
        #endif
        vec2 fcUvA = fcAtlasUv( fcCell, fcP, fcLod );
        vec2 fcGx = fcPaneDx * ( 1.0 - 2.0 * FC_ATLAS_GUARD ) / FC_ATLAS_CELLS, fcGy = fcPaneDy * ( 1.0 - 2.0 * FC_ATLAS_GUARD ) / FC_ATLAS_CELLS;
        vec3 fcRoom = textureGrad( fcWindowDay, fcUvA, fcGx, fcGy ).rgb;
        fcAtlasNight = mix( fcMeanNight, textureGrad( fcWindowNight, fcUvA, fcGx, fcGy ).rgb, fcAtlasMix );
        // The shared building shader adds the same daylight reflection to atlas and fallback rooms.
        glass = mix( glass, fcRoom * FC_ATLAS_TRANSMISSION, fcAtlasMix );
      }
    }
`;

/** The exact lines of BUILDING_FRAGMENT / BUILDING_EMISSIVE (materials.ts) this module edits. All anchors must be present. */
export const WINDOW_ATLAS_ANCHORS = {
  main: "void main() {",
  light: "    float litLevel = ",
  blind: "    glass = mix( glass, blindColor * blindLines, blind * ( 1.0 - far ) * 0.72 );",
  reveal: "    vec2 paneEdge = min( roomUv, 1.0 - roomUv );",
  emissive: "  totalEmissiveRadiance += fcLightCol * fcLit * fcNight * 1.1;",
} as const;

/**
 * Insert the atlas code into the building fragment shader. Returns null, and changes nothing, unless every
 * anchor line is present exactly as written: a half-applied edit would leave an undeclared name and the
 * building shader would not compile. Pure, so a unit test can run it on the real shader text.
 */
export function patchWindowAtlasShader(src: string, steps: number, cellPx: number | null): string | null {
  const a = WINDOW_ATLAS_ANCHORS;
  for (const anchor of Object.values(a)) if (!src.includes(anchor)) return null;
  const out = src
    .replace(a.main, `${PARS(steps, cellPx)}\n${a.main}`)
    // The shader's own blind band would sit on top of rooms that already have blinds. The factor is written
    // inline (it equals 1 - fcAtlasMix for upper floors) so this edit needs no other line of the shader.
    .replace(a.blind, a.blind.replace("blind * (", "blind * ( shop ? 1.0 : smoothstep( 0.45, 0.985, far ) ) * ("))
    // The room goes in just before the reveal shade, after any other room code (the facade-kit hook), so it wins near the camera.
    .replace(a.reveal, `${DAY}\n${a.reveal}`)
    .replace(a.emissive, "  totalEmissiveRadiance += ( mix( fcLightCol, fcAtlasNight * fcWindowNightGain, fcAtlasOn ) * fcLit + fcAtlasSpill * fcWindowNightGain ) * fcNight * 1.1;");
  // Every edit must have landed; otherwise keep the original shader.
  for (const marker of ["FC_HAS_WINDOW_ATLAS", "shop ? 1.0 : smoothstep( 0.45, 0.985, far )", "fcAtlasCell( id, fcFamily, fcSeed )", "fcAtlasSpill * fcWindowNightGain"]) {
    if (!out.includes(marker)) return null;
  }
  return out;
}

function install(material: THREE.MeshStandardMaterial, atlas: Atlas, steps: number, cellPx: number | null): (() => void) | null {
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  // A lit room averages WINDOW_ATLAS_LIT_LUMINANCE before fcLit: lamps and shades clip to white, walls,
  // shelves and pictures stay readable under ACES. Far windows show the cell mean at the same level.
  const litMean = WINDOW_ATLAS_NIGHT_LIT_MEAN;
  const gain = WINDOW_ATLAS_LIT_LUMINANCE / (0.2126 * litMean[0] + 0.7152 * litMean[1] + 0.0722 * litMean[2]);
  const useSteps = atlas.depth ? steps : 0;
  let warned = false;
  const compile: THREE.Material["onBeforeCompile"] = function (this: THREE.MeshStandardMaterial, shader, renderer) {
    before.call(this, shader, renderer);
    const patched = patchWindowAtlasShader(shader.fragmentShader, useSteps, cellPx);
    if (patched === null) {
      if (!warned) { warned = true; console.warn("window-atlas: the building shader changed; windows keep their flat colours"); }
      return;
    }
    Object.assign(shader.uniforms, {
      fcWindowDay: { value: atlas.day }, fcWindowNight: { value: atlas.night }, fcWindowNightGain: { value: gain },
      ...(atlas.depth && useSteps > 0 ? { fcWindowDepth: { value: atlas.depth } } : {}),
    });
    shader.fragmentShader = patched;
  };
  const key = () => `${cache.call(material)}|fc:window-atlas:v7:${useSteps}:${cellPx}`;
  material.onBeforeCompile = compile;
  material.customProgramCacheKey = key;
  material.needsUpdate = true;
  return () => {
    if (material.onBeforeCompile !== compile) return;
    material.onBeforeCompile = before;
    if (material.customProgramCacheKey === key) material.customProgramCacheKey = cache;
    material.needsUpdate = true;
  };
}

function release(texture: THREE.Texture): void {
  texture.dispose();
  const image = texture.image as { close?: () => void } | undefined;
  image?.close?.();
}

async function sheet(bytes: Uint8Array | Blob, colour: boolean, anisotropy: number): Promise<THREE.Texture> {
  // colour false = the depth sheet: one channel, uploaded as R8 (a quarter of the memory of RGBA8).
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: "image/webp" });
  if (blob.size === 0 || blob.size > 6_000_000) throw new Error("Window atlas size is invalid");
  let texture: THREE.Texture;
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    texture = new THREE.Texture(bitmap);
    texture.flipY = false; // ImageBitmap was flipped exactly once while decoding.
  } else {
    const url = URL.createObjectURL(blob);
    try { texture = await new THREE.TextureLoader().loadAsync(url); }
    finally { URL.revokeObjectURL(url); }
  }
  const image = texture.image as { width: number; height: number };
  if (image.width !== image.height || image.width % 8 !== 0) {
    release(texture);
    throw new Error("Window atlas must be a square sheet of 8 by 8 cells");
  }
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (!colour) { texture.format = THREE.RedFormat; texture.internalFormat = "R8"; }
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = colour ? anisotropy : 1;
  texture.needsUpdate = true;
  return texture;
}

/** Start the optional window atlas using Assets.bytes (loose or packed); owns its textures only. */
export function loadWindowAtlas(
  materials: BuildingMaterials,
  bytesProvider: BytesProvider,
  options: { anisotropy?: number; steps?: number; tier?: "high" | "low" } = {},
): WindowAtlas {
  // The node-material path draws its own windows; do not download sheets it cannot use.
  if (isGpuMaterialsEnabled()) {
    return { ready: Promise.resolve({ loaded: false, disposed: false }), state: "ready", dispose() {} };
  }
  let state: WindowAtlas["state"] = "loading";
  const owned: THREE.Texture[] = [];
  const restore: Array<() => void> = [];
  const anisotropy = Math.max(1, Math.min(8, Math.floor(options.anisotropy ?? 4)));
  // Low tier: 1024 px sheets, no depth sheet and no reveal (2 colour reads per near window pixel, 11 MB of textures).
  const low = options.tier === "low";
  const steps = low ? 0 : Math.max(0, Math.min(12, Math.floor(options.steps ?? WINDOW_ATLAS_STEPS)));
  const files: readonly string[] = low ? WINDOW_ATLAS_FILES_LOW : steps > 0 ? WINDOW_ATLAS_FILES : WINDOW_ATLAS_FILES.slice(0, 2);
  const ready = Promise.allSettled(files.map(async (file, i) =>
    sheet(await bytesProvider(WINDOW_ATLAS_ROOT + file), i < 2, anisotropy))).then((outcomes): WindowAtlasResult => {
    const textures = outcomes.flatMap(outcome => outcome.status === "fulfilled" ? [outcome.value] : []);
    if (state === "disposed" || outcomes.some(outcome => outcome.status === "rejected")) {
      textures.forEach(release);
      if (state !== "disposed") state = "failed";
      return { loaded: false, disposed: state === "disposed" };
    }
    owned.push(...textures);
    const atlas: Atlas = { day: textures[0]!, night: textures[1]!, depth: textures[2] ?? null };
    const cellPx = low ? (atlas.day.image as { width: number }).width / 8 : null; // (a phone decodes its sheets smaller, and keeps that size)
    for (const material of [materials.building, materials.buildingFlat]) {
      const undo = install(material, atlas, steps, cellPx);
      if (undo) restore.push(undo);
    }
    state = "ready";
    return { loaded: true, disposed: false };
  });
  return {
    ready,
    get state() { return state; },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      restore.splice(0).reverse().forEach(undo => undo());
      owned.splice(0).forEach(release);
    },
  };
}
