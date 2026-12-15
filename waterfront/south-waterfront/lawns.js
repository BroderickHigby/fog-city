// Surveyed lawn outlines in sites.mjs and metre-aligned NAIP colour share the same frame.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

export function lawnHeight(bed, x, z) {
  if (bed.id !== 'rincon-oval') return bed.top;
  const dx = x - 327.7, dz = z - 434;
  const across = (.88 * dx - .475 * dz) / 13.4;
  const along = (.475 * dx + .88 * dz) / 32;
  const dome = Math.max(0, 1 - across * across - along * along);
  return bed.top + 2.1 * dome * dome;
}

export function addLawnTop(builder, bed) {
  const ring = bed.polygon;
  const indices = T.ShapeUtils.triangulateShape(ring.map(([x,z]) => new T.Vector2(x,z)), []);
  const start = builder.p.length / 3;
  const vertex = ([x,z]) => [x, lawnHeight(bed,x,z), z];
  function emit(a,b,c) {
    const edges = [[a,b,c],[b,c,a],[c,a,b]];
    const [p,q,other] = edges.reduce((best,e) => length(e) > length(best) ? e : best);
    if (bed.id === 'rincon-oval' && length([p,q]) > 25) {
      const mid = [(p[0]+q[0])/2,(p[1]+q[1])/2];
      emit(p,mid,other); emit(mid,q,other);
    } else {
      const up = (b[0]-a[0])*(c[1]-a[1]) < (b[1]-a[1])*(c[0]-a[0]);
      builder.tri(vertex(a),vertex(up ? b : c),vertex(up ? c : b),[.076,.124,.047]);
    }
  }
  function length([a,b]) { return (b[0]-a[0])**2 + (b[1]-a[1])**2; }
  for (const [i,j,k] of indices) emit(ring[i],ring[j],ring[k]);
  return { start, end:builder.p.length/3, brannan:bed.id==='brannan-lawn' };
}

export function applyLawnUVs(geometry, ranges) {
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count*3);
  for (const {start,end,brannan} of ranges) for (let i=start;i<end;i++) {
    const x=pos.getX(i),z=pos.getZ(i);
    uv[3*i] = (brannan ? 664+4*(x-500) : 4*(x-268))/896;
    uv[3*i+1] = 1-4*(z-(brannan ? 1202 : 350))/768;
    uv[3*i+2] = 1;
  }
  geometry.setAttribute('lawnUv',new T.BufferAttribute(uv,3));
}

export function lawnMaterial(base, disposables, onPhoto) {
  const material = base.clone();
  material.name = 'Waterfront planted ground';
  disposables.push(material);
  if (typeof document === 'undefined' || !document.createElementNS) return material;
  const loader = new T.TextureLoader();
  const aerial = loader.load(new URL('./waterfront-lawns.webp',import.meta.url).href, texture=>onPhoto(texture.image));
  aerial.colorSpace = T.SRGBColorSpace; aerial.anisotropy = roleAnisotropy('ground',8);
  const blades = loader.load(new URL('../landscape/turf-detail.webp',import.meta.url).href);
  blades.wrapS = blades.wrapT = T.RepeatWrapping; blades.anisotropy = roleAnisotropy('ground',8);
  disposables.push(aerial,blades);
  material.onBeforeCompile = shader => {
    shader.uniforms.lawnAerial = {value:aerial}; shader.uniforms.lawnBlades = {value:blades};
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nattribute vec3 lawnUv; varying vec3 vLawn; varying vec2 vMetres;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvLawn=lawnUv; vMetres=position.xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nuniform sampler2D lawnAerial, lawnBlades; varying vec3 vLawn; varying vec2 vMetres;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vLawn.z > .5) {
        vec3 colour = texture2D(lawnAerial,vLawn.xy).rgb;
        float grain = texture2D(lawnBlades,vMetres*.50).b;
        float detail = 1.0-smoothstep(.04,.28,max(fwidth(vMetres.x),fwidth(vMetres.y)));
        diffuseColor.rgb = colour * (1.0 + (grain-.5)*.56*detail);
      }`);
  };
  material.customProgramCacheKey = () => 'waterfront-lawn-atlas-1';
  return material;
}
