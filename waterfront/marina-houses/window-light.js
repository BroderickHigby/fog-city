import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder, Kit } from '../marina-landmarks/geometry.js';
import { SURFACES, UvBuilder, routeTrim } from './surfaces.js';

// Store one occupancy bit per glazing vertex in the existing material batch.
// A window and its transom share that bit across all their triangles.
class ResidentialGlass extends Builder {
  occupiedRooms = [];

  recordRoom(startTriangle, [x,y,z]) {
    const seed = Math.sin(Math.floor(x/3.1)*33.7 + Math.floor(y/2.7)*15.1 + Math.floor(z/3.1)*52.9)*4397.3;
    if (seed - Math.floor(seed) > .67) this.occupiedRooms.push([startTriangle, this.triangles]);
  }

  geometry() {
    const geometry = super.geometry();
    const occupancy = new Uint8Array(this.triangles * 3);
    for (const [start, end] of this.occupiedRooms) occupancy.fill(1, start * 3, end * 3);
    geometry.setAttribute('roomOccupied', new T.Uint8BufferAttribute(occupancy, 1));
    return geometry;
  }
}

export function residentialKit(materials) {
  const kit = new Kit(materials);
  kit.b.glass = new ResidentialGlass();
  for (const key of Object.keys(SURFACES)) if (materials[key]) kit.b[key] = new UvBuilder();
  routeTrim(kit);
  return kit;
}

export function addResidentialLighting(material) {
  const glow = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.roomGlow = glow;
    shader.vertexShader = 'attribute float roomOccupied; varying float roomOn;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nroomOn=roomOccupied;');
    shader.fragmentShader = 'uniform float roomGlow; varying float roomOn;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.60,.38,.19)*roomOn*roomGlow;');
  };
  // `level` (0 to 1) overrides the night-only default, for a row that lights some rooms at dusk.
  return (id, level) => { glow.value = level ?? (id === 'night' ? 1 : 0); };
}

// Scanned stucco grain (CC0 scan, Poly Haven white_stucco_02, luminance only, centred on 0.5) laid over a
// vertex-coloured kit material in world metres: one scan on three world planes, weighted by the face
// direction. 1.8 m repeat, plus the same scan at 13 m as soft weather blotches. One texture serves every
// kit block (Marina Boulevard, Scott, North Point, Mallorca). In Node nothing loads and the mix stays 0.
const STUCCO_DETAIL = new URL('./kit/textures/stucco-detail.webp', import.meta.url).href;
const stucco = { stuccoMap:{ value:null }, stuccoMix:{ value:0 } };
let stuccoRequested = false;

export function addScanStucco(material) {
  if (typeof document !== 'undefined' && !stuccoRequested) {
    stuccoRequested = true;
    new T.TextureLoader().load(STUCCO_DETAIL, map => {
      map.wrapS = map.wrapT = T.RepeatWrapping; map.colorSpace = T.NoColorSpace; map.anisotropy = roleAnisotropy('facade',8);
      stucco.stuccoMap.value = map; stucco.stuccoMix.value = 1;
    }, undefined, () => {});
  }
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, stucco);
    if (!shader.vertexShader.includes('housePoint')) {
      shader.vertexShader = 'varying vec3 housePoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nhousePoint=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader = 'varying vec3 housePoint;\n' + shader.fragmentShader;
    }
    shader.fragmentShader = 'uniform sampler2D stuccoMap;uniform float stuccoMix;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
       vec3 faceDir = abs(normalize(cross(dFdx(housePoint), dFdy(housePoint))));
       faceDir = faceDir*faceDir; faceDir /= faceDir.x+faceDir.y+faceDir.z;
       vec3 stuccoAt = housePoint/1.8, blotchAt = housePoint/13.0;
       float stuccoFine = texture2D(stuccoMap, stuccoAt.zy).g*faceDir.x + texture2D(stuccoMap, stuccoAt.xz).g*faceDir.y + texture2D(stuccoMap, stuccoAt.xy).g*faceDir.z;
       float stuccoBroad = texture2D(stuccoMap, blotchAt.zy+.37).g*faceDir.x + texture2D(stuccoMap, blotchAt.xz+.37).g*faceDir.y + texture2D(stuccoMap, blotchAt.xy+.37).g*faceDir.z;
       diffuseColor.rgb *= mix(1.0, (0.62+0.76*stuccoFine)*(0.86+0.28*stuccoBroad), stuccoMix);`);
  };
  material.customProgramCacheKey = () => 'scan-stucco:' + (before ? 'grain' : 'plain');
}
