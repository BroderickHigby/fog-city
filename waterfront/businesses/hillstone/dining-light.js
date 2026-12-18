// Static diffuse bounce around the restaurant's lamps. One filtered sample serves
// all the room surfaces. No scene lights, shadow maps or extra draws are required.
import { Data3DTexture, Float32BufferAttribute, LinearFilter, RedFormat } from 'three';
import { fcUniforms } from '../../../src/render/materials.ts';

const height = 3.3, depth = 3.5;
const dimensions = [112, 18, 20];
// Native terrain sampled at nine equally spaced stations on the exposed brick toe.
const paving = [-.1261,-.2016,-.2080,-.1545,-.1264,-.0960,-.0472,.0182,.0664];

export function diningLightField(length, lamps) {
  const [nx, ny, nz] = dimensions;
  const values = new Uint8Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const u = (x + .5) * length / nx;
        const h = (y + .5) * height / ny;
        const d = (z + .5) * depth / nz;
        let irradiance = 0;
        for (const lamp of lamps) {
          const lateral = (u - lamp.u) / lamp.radius;
          const vertical = (h - lamp.h) / lamp.vertical;
          const behind = (d - lamp.d) / lamp.reach;
          const r = lateral*lateral + vertical*vertical + behind*behind;
          irradiance += lamp.power * (.83*Math.exp(-r) + .17*Math.exp(-.29*r));
        }
        values[x + nx*(y + ny*z)] = Math.round(255*Math.min(1, irradiance));
      }
    }
  }
  const field = new Data3DTexture(values, nx, ny, nz);
  field.name = 'restaurant:lamp pools';
  field.format = RedFormat;
  field.minFilter = field.magFilter = LinearFilter;
  field.unpackAlignment = 1;
  field.needsUpdate = true;
  return field;
}

export function applyDiningLight(geometry, material, field, a, b, floor, weatheredBrick) {
  const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz);
  const pos = geometry.attributes.position, coords = new Float32Array(4*pos.count);
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i)-a[0], z = pos.getZ(i)-a[1];
    const u = (x*dx+z*dz)/length;
    const t = Math.max(0,Math.min(8,8*u/length)), k = Math.min(7,Math.floor(t));
    const grade = paving[k]+(paving[k+1]-paving[k])*(t-k);
    coords.set([u,pos.getY(i)-floor,(x*dz-z*dx)/length,grade],4*i);
  }
  geometry.setAttribute('diningCoord',new Float32BufferAttribute(coords,4));
  material.onBeforeCompile = shader => {
    shader.uniforms.diningIrradiance = { value:field };
    shader.uniforms.diningNight = fcUniforms.fcNight;
    shader.uniforms.diningLength = {value:length};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 diningCoord;\nvarying vec4 vDining;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDining = diningCoord;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec4 vDining;
      uniform highp sampler3D diningIrradiance;
      uniform float diningNight;
      uniform float diningLength;
    `);
    if (weatheredBrick) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        if(vDining.x > -.1 && vDining.x < diningLength+.1 && vDining.z > -.40 && vDining.z < .31) {
          float above = vDining.y - vDining.w;
          float uneven = .046*sin(vDining.x*2.2) + .025*sin(vDining.x*5.1 + .6);
          float splash = 1.0 - smoothstep(.025, .41 + uneven, above);
          float edge = exp(-16.0*abs(above-.25-uneven));
          diffuseColor.rgb *= mix(vec3(1.0),vec3(.66,.61,.51),splash);
          diffuseColor.rgb += edge * vec3(.009,.007,.004);
        }
      `);
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      vec3 room = vDining.xyz / vec3(diningLength, 3.3, 3.5);
      if(all(greaterThan(room,vec3(0.0))) && all(lessThan(room,vec3(1.0)))) {
        float light = texture(diningIrradiance,room).r;
        float night = smoothstep(.12,.90,diningNight);
        vec3 surface = .075 + .91*sqrt(max(diffuseColor.rgb,vec3(0.0)));
        totalEmissiveRadiance += light * (.18 + 1.22*night) * surface * vec3(1.0,.56,.28);
      }
    `);
  };
  material.customProgramCacheKey = () => weatheredBrick ? 'restaurant:brick bounce' : 'restaurant:room bounce';
}
