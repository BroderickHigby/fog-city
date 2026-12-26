// What years outdoors leave on a San Francisco street: rain streaks under the window sills, soot under
// the roof edge, splashed dirt where a wall meets the sidewalk, sun-faded paint, and gum, spills and
// rubber on the sidewalk itself. Arithmetic on coordinates the shaders already have: no texture, no
// draw, no vertex data. Not installed at Low (phones).
import { RED_M, YELLOW_M } from '../curb-paint.mjs';
import { WINDOW_DEPTH_ANCHOR, WINDOW_DEPTH_GLSL } from './window-depth.mjs';

const FRAME = '    vec3 frameColor = mix( diffuseColor.rgb * 0.54, fcTrimColor, fcCharacter );';
const ROUGH = '#include <roughnessmap_fragment>';

// In the window block, before the frames and sills are painted: each window drains down the wall below it.
const SILL_STREAKS = /* glsl */ `
    if ( !shop && fcAge > 0.0 ) {
      // Meters under the sill of this window, or of the one a floor up when above this opening.
      float under = ( win.z - f.y + step( win.z, f.y ) ) * cell.y;
      float side = min( f.x - win.x, win.y - f.x ) * cell.x;
      float runs = fcNoise( vec2( vFcUv.x * 11.0, floor( vFcUv.y / cell.y + 1.0 - win.z ) * 3.7 + fcSeed * 53.0 ) );
      // Water leaves a sill at its ends first.
      float ends = 1.0 - smoothstep( 0.05, 0.28, abs( side ) );
      float reach = 0.35 + 1.5 * fcHash( id + fcSeed * 17.0 );
      float streak = smoothstep( 0.42 - 0.3 * ends, 0.9, runs ) * smoothstep( -0.1, 0.02, side )
        * exp( -max( under, 0.0 ) / reach );
      fcGrime += streak * ( 0.34 + 0.2 * ends ) * ( 1.0 - far );
    }
`;

// Behind the panes, before their edges are shaded: in half of the windows somebody let a blind or a curtain
// down, as far as they liked. Pale cloth breaks up a long front of equal dark openings, from far away too.
const PANE = '    vec2 paneEdge = min( roomUv, 1.0 - roomUv );';
const BLINDS = /* glsl */ `
    if ( !shop && fcModern < 0.5 ) {
      float who = fcHash( id * 2.3 + fcSeed * 53.0 ), paneH = max( win.w - win.z, 0.05 );
      float down = who > 0.5 ? 0.18 + 0.8 * fract( who * 9.7 ) : 0.0, soft_ = fw.y / paneH;
      vec3 cloth = mix( vec3( 0.40, 0.385, 0.34 ), vec3( 0.27, 0.24, 0.195 ), fract( who * 31.0 ) );
      cloth *= 1.0 - 0.10 * ( 0.5 + 0.5 * sin( ( f.y - win.z ) * cell.y * 40.0 ) ) * ( 1.0 - smoothstep( 0.015, 0.05, fcPixelM ) );
      glass = mix( glass, cloth, mix( step( 0.5, who ) * smoothstep( 1.0 - down - soft_, 1.0 - down + soft_, ( f.y - win.z ) / paneH ), 0.28, far ) );
    }
`;

const WALL = /* glsl */ `
  if ( vFcFacade.w < 0.5 && fcAge > 0.0 ) {
    float up = max( vFcUv.y - vFcGround, 0.0 );
    float below = max( vFcBuilding.z - ( vFcBuildingWorld.y - vFcBuilding.y ), 0.0 );
    float blotch = fcNoise( vFcUv * vec2( 0.9, 1.7 ) + fcSeed * 91.0 );
    float drip = fcNoise( vec2( vFcUv.x * 2.6 + fcSeed * 37.0, vFcUv.y * 0.12 ) );
    // Splashed dirt, thickest at the sidewalk, with an uneven top edge, and the damp line at the joint.
    fcGrime += 0.46 * exp( -up / ( 0.15 + 0.75 * blotch ) ) + 0.3 * ( 1.0 - smoothstep( 0.02, 0.1 + fcPixelM, up ) );
    // Soot the rain draws down from the roof edge.
    fcGrime += fcCharacter * 0.42 * smoothstep( 0.35, 0.85, drip ) * exp( -below / ( 0.6 + 2.2 * drip ) );
    // Old paint is never one color: sun-bleached and damp areas several meters wide.
    float fade = fcNoise( vFcUv * vec2( 0.16, 0.24 ) + fcSeed * 23.0 ) - 0.5;
    diffuseColor.rgb *= 1.0 + fcAge * ( 1.0 - fcWin ) * ( fade * 0.34 + ( blotch - 0.5 ) * 0.12 );
    // Streets are painted house by house: one wall in five has gone long without it, the others show a trace.
    fcGrime = min( fcGrime, 0.7 ) * fcAge * ( 1.0 - fcWin ) * mix( 0.28, 1.0, step( 0.8, fract( fcSeed * 5.77 ) ) );
    // A long wall was built and painted in parts: 16 to 24 m each with its own tone, a rain pipe where two meet.
    // (a part ends between two windows; a short house is one part and keeps its own paint)
    if ( fcModern < 0.5 ) {
      float partM = fcBaseGrid.x * ceil( ( 14.0 + 8.0 * fract( fcSeed * 23.0 ) ) / fcBaseGrid.x );
      float part = floor( vFcUv.x / partM ), own = part == 0.0 ? 0.5 : fcHash( vec2( part, fcSeed * 61.0 ) );
      diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.80, 0.79, 0.78 ), vec3( 1.16, 1.13, 1.07 ), own ), 1.0 - fcWin );
      float pipe = part == 0.0 ? 0.0 : fcBand( 0.03, 0.14, vFcUv.x - part * partM, fcPixelM );
      diffuseColor.rgb *= 1.0 - 0.45 * pipe * ( 1.0 - smoothstep( 0.05, 0.3, fcPixelM ) ) * ( 1.0 - fcWin );
    }
    // Grime takes light and color together, toward a warm grey-brown.
    float light = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.30, 0.26, 0.21 ) * light, fcGrime );
  }
`;

// The concrete shader (harbor-grade/concrete.js) already pours, scores, cracks and repairs its slabs.
// slab: meters along the street and across it from the curb; part 3 is the curb's upright face.
const SIDEWALK = /* glsl */ `
{
  float agePx = max(length(fwidth(vHgSlab)), 1e-4);
  float ageNear = 1.0 - smoothstep(0.03, 0.12, agePx), ageMid = 1.0 - smoothstep(0.15, 0.7, agePx);
  vec2 ageP = vHgLocal.xz;
  float dirt = 0.0;
  if (vHgPart > 2.5 && vHgPart < 3.5) {
    // Tires rub the curb face in long black arcs.
    dirt = 0.55 * ageMid * smoothstep(0.35, 0.75, hgNoise(vec2(vHgSlab.x * 0.7, 3.0)));
  } else if (vHgSlab.y < 0.0) {
    // The gutter: old gray concrete, black where water and dust stand at the curb, tires and oil toward the asphalt.
    float from = -vHgSlab.y, lap = 0.6 - from + 0.05 * (hgNoise(vHgSlab * vec2(1.3, 9.0)) - 0.5);
    hgC.rgb *= vec3(0.62, 0.63, 0.64) * (0.86 + 0.28 * hgNoise(vec2(vHgSlab.x * 0.33, 11.0)));
    dirt = 0.62 * ageMid * exp(-from / 0.09) * (0.45 + 0.55 * hgNoise(ageP * 2.3));
    dirt += 0.30 * smoothstep(0.35, 0.8, hgNoise(ageP * 0.9 + 3.0)) * (0.5 + 0.5 * hgNoise(ageP * 6.1));
    dirt += 0.5 * ageMid * (1.0 - smoothstep(0.0, 0.05, lap));
  } else if (vHgPart < 0.5 && vHgPart > -4.5) {
    float across = vHgSlab.y;
    // Decades of feet and rain take a new pour down to a mid grey.
    hgC.rgb *= vec3(0.71, 0.73, 0.75);
    // Foot traffic keeps the middle pale; dust and leaf stain settle by the curb.
    dirt = 0.42 * ageMid * exp(-across / 0.38) * (0.25 + hgNoise(ageP * 1.7));
    // Spills and damp: a few soft patches a meter or two wide.
    dirt += 0.42 * ageMid * smoothstep(0.48, 0.84, hgNoise(ageP * 0.62 + 9.0)) * (0.55 + 0.45 * hgNoise(ageP * 4.1));
    // The curb stone: its own pour, with a joint behind it and a rounded, rubbed lip.
    if (vHgPart > -3.5) {
      float acrossAA = max(fwidth(across), 0.002);
      float curb = 1.0 - smoothstep(0.155 - acrossAA, 0.155 + acrossAA, across);
      hgC.rgb *= 1.0 + curb * (0.10 + 0.10 * hgNoise(vec2(vHgSlab.x * 0.41, 7.0)) - 0.16 * (1.0 - smoothstep(0.0, 0.03, across)));
      dirt += 0.55 * ageMid * (1.0 - smoothstep(0.004, 0.004 + 1.5 * acrossAA, abs(across - 0.16)));
    }
    // Old gum, trodden flat and black: small spots, in groups with clean paving between.
    if (ageNear > 0.0) {
      vec2 cell = floor(ageP * 3.2), at = fract(ageP * 3.2) - 0.5;
      float pick = hgHash(cell + 5.0);
      vec2 off = (vec2(hgHash(cell + 1.7), hgHash(cell + 8.9)) - 0.5) * 0.85;
      float r = 0.035 + 0.05 * fract(pick * 57.0), aa = 3.2 * agePx;
      float spot = (1.0 - smoothstep(r - aa, r + aa, length(at - off))) * min(1.0, r / aa);
      dirt += 0.5 * ageNear * spot * step(pick, 0.5 * smoothstep(0.45, 0.95, hgNoise(ageP * 0.41 + 4.0)));
    }
  }
  dirt = min(dirt, 0.8);
  hgC.rgb *= mix(vec3(1.0), vec3(0.30, 0.27, 0.23), dirt);
  // Curb paint (curb-paint.mjs) on the face and the top of the stone: red by the crosswalks, yellow loading zones.
  if (vCurbZone.x < 60.0 && vHgSlab.y < 0.17 && (vHgPart > -3.5)) {
    float zone = vCurbZone.x, zoneAA = max(fwidth(zone), 0.01);
    float red = 1.0 - smoothstep(RED_M - zoneAA, RED_M + zoneAA, zone);
    float yellow = vCurbZone.y * smoothstep(YELLOW_A - zoneAA, YELLOW_A + zoneAA, zone) * (1.0 - smoothstep(YELLOW_B - zoneAA, YELLOW_B + zoneAA, zone));
    float inPaint = max(red, yellow);
    // Bumpers and tires chip it; the lip of the stone goes first.
    float chips = smoothstep(0.5, 0.72, hgNoise(vec2(vHgSlab.x * 3.1, vHgLocal.y * 9.0)) * 0.6 + hgNoise(vHgLocal.xz * 11.0) * 0.4);
    float keep = inPaint * (1.0 - 0.75 * chips * ageMid) * (1.0 - 0.35 * dirt);
    vec3 coat = mix(vec3(0.46, 0.035, 0.03), vec3(0.62, 0.40, 0.035), step(red, yellow)) * (0.82 + 0.3 * hgNoise(vHgLocal.xz * 0.8));
    hgC.rgb = mix(hgC.rgb, coat / max(diffuseColor.rgb, vec3(0.05)), keep);
  }
}
`;

// The city land between the raised sidewalk and the walls (fcLot in src/render/materials.ts), so the
// two halves of one real sidewalk match in color and wear.
const LOT_ANCHOR = '  vec2 slab = fcP / vec2( 1.5, 2.0 );';
const LOT = /* glsl */ `
  if ( fcLot > 0.0 ) {
    float lotDirt = 0.42 * smoothstep( 0.48, 0.84, fcN( fcP * 0.62 + 9.0 ) ) * ( 0.55 + 0.45 * fcN( fcP * 4.1 ) )
      * ( 1.0 - smoothstep( 0.15, 0.7, fcPixelM ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.90, 0.85, 0.77 ) * mix( vec3( 1.0 ), vec3( 0.30, 0.27, 0.23 ), lotDirt ), fcLot );
  }
`;

function replaceOnce(source, anchor, text) {
  if (source.split(anchor).length !== 2) throw new Error(`street-age: expected one "${anchor.trim()}"`);
  return source.replace(anchor, () => text);
}

/** Weather a building wall material (src/render/materials.ts). Call before the facade kit wraps it. */
export function installWallAge(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let src = shader.fragmentShader;
    // Glass and metal towers are washed: they keep a quarter of it. All of it is gone before it is subpixel.
    src = replaceOnce(src, '#include <color_fragment>', `#include <color_fragment>
  float fcGrime = 0.0;`);
    src = replaceOnce(src, '  float fcWallDetail = 1.0;', `  float fcWallDetail = 1.0;
  float fcAge = ( 1.0 - 0.75 * fcModern ) * ( 0.55 + 0.6 * fract( fcSeed * 9.13 ) ) * ( 1.0 - smoothstep( 0.12, 0.6, fcPixelM ) );`);
    src = replaceOnce(src, FRAME, `${SILL_STREAKS}${FRAME}`);
    src = replaceOnce(src, WINDOW_DEPTH_ANCHOR, `${WINDOW_DEPTH_GLSL}${WINDOW_DEPTH_ANCHOR}`);
    src = replaceOnce(src, PANE, `${BLINDS}${PANE}`);
    src = replaceOnce(src, ROUGH, `${WALL}${ROUGH}`);
    shader.fragmentShader = src;
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:wall-age-v3`;
}

/** Age the raised sidewalks (roadside.js createCurbView). The geometry carries `curbZone` (curb-paint.mjs). */
export function installSidewalkAge(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 curbZone;\nvarying vec2 vCurbZone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCurbZone = curbZone;');
    const surface = SIDEWALK.replaceAll('RED_M', RED_M.toFixed(2)).replaceAll('YELLOW_A', YELLOW_M[0].toFixed(2)).replaceAll('YELLOW_B', YELLOW_M[1].toFixed(2));
    shader.fragmentShader = replaceOnce(shader.fragmentShader, 'hgHeight = hgC.a;', `hgHeight = hgC.a;${surface}`)
      .replace('#include <common>', '#include <common>\nvarying vec2 vCurbZone;');
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:sidewalk-age-v4`;
}

/** Age the paved city land of the tiles' ground material. */
export function installLotAge(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.fragmentShader = replaceOnce(shader.fragmentShader, LOT_ANCHOR, `${LOT}${LOT_ANCHOR}`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:lot-age-v1`;
}
