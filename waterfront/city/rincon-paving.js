// Station and offset in metres along the traced seawall. Pours run across the path.
import { SEAWALL } from '../south-waterfront/sites.mjs';
import { pageQuality } from '../load-time/quality.js';
// How near a vertex colour must be to the one that is meant: a phone or tablet keeps it to .0005 (air-perf/thin-lists.js).
const SAME_COLOR = pageQuality.handheld ? '.0006' : '.0001';
const line = SEAWALL.find(run => run.id === 'rincon').line;
let station = 0;
const sections = line.slice(1).map(([x,z], i) => {
  const [ax,az] = line[i], length = Math.hypot(x-ax,z-az);
  const glsl = `if (p.y <= ${z.toFixed(2)}) {
    vec2 delta = p - vec2(${ax.toFixed(2)}, ${az.toFixed(2)});
    vec2 tangent = vec2(${((x-ax)/length).toFixed(6)}, ${((z-az)/length).toFixed(6)});
    return vec2(${station.toFixed(3)} + dot(delta,tangent), dot(delta,vec2(tangent.y,-tangent.x)));
  }`;
  station += length;
  return glsl;
}).join('\n');
export function installRinconPaving(material, deck=false) {
  const previous = material.onBeforeCompile, cache = material.customProgramCacheKey;
  material.onBeforeCompile = function(shader,renderer) {
    previous.call(this,shader,renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 rinconWorld;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nrinconWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 rinconWorld;
      vec2 promenadeMetres(vec2 p) { ${sections} return vec2(0.,1000.); }
      ${deck ? `float landingTone(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        vec4 n=fract(sin(dot(i,vec2(27.619,57.287)) + vec4(0.,27.619,57.287,84.906))*13758.54);
        return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y)-.5;
      }` : ''}`)
      .replace('#include <emissivemap_fragment>',`
      ${deck ? `// Only the Pier 3 asphalt top carries this vertex colour.
      if (abs(vColor.r-.167)<${SAME_COLOR} && abs(vColor.g-.183)<${SAME_COLOR}) {
        vec2 p=rinconWorld.xz;
        float pixel=max(fwidth(p.x),fwidth(p.y));
        float wear=.22*landingTone(p*.15)+.11*landingTone(p*.65);
        float grit=.21*landingTone(p*16.)*(1.-smoothstep(.01,.065,pixel));
        diffuseColor.rgb*=1.+wear+grit;
        roughnessFactor=.94;
      }` : ''}
      ${deck ? '' : `if (rinconWorld.z > 242.1 && rinconWorld.z < 525.4 && rinconWorld.x > 180. && rinconWorld.x < 462.) {
        if (promenadeMetres(rinconWorld.xz).y > .45) discard;
      }`}
      if (rinconWorld.z > 242.1 && rinconWorld.z < 525. && rinconWorld.x > 145. && rinconWorld.x < 430.) {
        vec2 path = promenadeMetres(rinconWorld.xz);
        vec3 surfaceNormal = cross(dFdx(rinconWorld),dFdy(rinconWorld));
        float up = abs(surfaceNormal.y)/max(length(surfaceNormal),.0001);
        if (path.y > -54. && path.y < -.63 && up > .88) {
          vec2 periods = vec2(2.85,2.05);
          vec2 groove = abs(fract(path/periods+.5)-.5)*periods;
          vec2 px = max(fwidth(path),vec2(.001));
          vec2 ink = min(clamp((px*.5+.009-groove)/px,0.,1.),vec2(.018)/px);
          float joint = max(ink.x,ink.y);
          float tint = fract(sin(dot(floor(path/periods+.5),vec2(12.9898,78.233)))*43758.5453);
          float subtle = mix(.985,1.015,tint)*(1.-.22*joint);
          float edge = smoothstep(-54.,-46.,path.y) * smoothstep(242.1,250.,rinconWorld.z) * (1.-smoothstep(518.,525.4,rinconWorld.z));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.278,.263,.242)*subtle,edge);
          roughnessFactor = .94;
          metalnessFactor = 0.;
          normal = nonPerturbedNormal;
        }
      }
      #include <emissivemap_fragment>`);
  };
  material.customProgramCacheKey=()=>cache.call(material)+'|rincon-path-'+deck;
}
