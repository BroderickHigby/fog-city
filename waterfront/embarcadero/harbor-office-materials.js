// Tinted office glass and buff masonry above the signed restaurant at 132.
import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { masonryTextures } from '../ballpark/materials.js';

function withOfficePosition(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 officeLocal; varying vec3 vOffice;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOffice=officeLocal;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
    '#include <common>\nvarying vec3 vOffice; uniform float uOfficeNight;');
}

function officeGlass(curtain, probe, night) {
  const material = new THREE.MeshPhysicalMaterial({
    name: curtain ? 'Harbor office blue-green curtain glass' : 'Harbor office sash glass',
    vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    forceSinglePass: true, roughness: curtain ? .10 : .075, clearcoat: .65, metalness: .12,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uOfficeNight = night;
    shader.uniforms.uOfficeProbe = {value: probe};
    shader.uniforms.uCurtain = {value: curtain ? 1 : 0};
    withOfficePosition(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nuniform sampler2D uOfficeProbe; uniform float uCurtain;')
      .replace('#include <opaque_fragment>', `
        vec3 eye=normalize(vViewPosition);
        float grazing=pow(1.-abs(dot(eye,normal)),2.);
        vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
        // The probe is the view across this street at the restaurant threshold.
        // Raise the reflected sightline to the office floors for the far pier.
        float front=dot(reflected.xz,vec2(.716838,-.697240));
        vec2 slopes=vec2(dot(reflected.xz,vec2(.697240,.716838))/1.70,reflected.y)/max(front,.01);
        slopes.y+=(vOffice.y-5.12)/85.;
        float valid=smoothstep(.015,.13,front)*(1.-smoothstep(.84,1.,max(abs(slopes.x),abs(slopes.y))));
        vec3 outside=texture2D(uOfficeProbe,clamp(.5+.5*slopes,.001,.999)).rgb;
        vec3 offAxis=outgoingLight;
        #ifdef USE_ENVMAP
          offAxis=getIBLRadiance(eye,normal,.095);
        #endif
        vec3 reflection=mix(offAxis*.77,outside,valid);
        float luminance=dot(reflection,vec3(.25,.59,.16));
        vec3 glazing=mix(reflection,vec3(luminance),mix(.22,.57,uCurtain));
        vec3 tint=mix(vec3(.34,.40,.44),vec3(.31,.52,.55),uCurtain);
        // The supplied pane tints represent the individual pieces of glass.
        float pane=clamp(.84+.26*diffuseColor.g,.84,1.11);
        float coating=uCurtain>.5 ? 1. : mix(.42,.91,smoothstep(.053,.18,diffuseColor.g));
        vec3 daytime=glazing*tint*pane*coating+mix(vec3(.002,.004,.005),vec3(.007,.022,.024),uCurtain);
        outgoingLight=mix(daytime,daytime*.067+outgoingLight*.04,uOfficeNight);
        diffuseColor.a=mix(mix(.43,.54,uCurtain)+.23*grazing,
                           mix(.10,.28,uCurtain)+.16*grazing,uOfficeNight);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'embarcadero-office-reflection';
  return material;
}

function installInteriorLight(material, night) {
  material.onBeforeCompile = shader => {
    withOfficePosition(shader);
    shader.uniforms.uOfficeNight = night;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float historic=1.-smoothstep(13.0,13.5,vOffice.y);
      float desk1=exp(-length((vOffice-vec3(2.65,10.6,2.1))*vec3(.66,.81,.44)));
      float desk2=exp(-length((vOffice-vec3(10.25,10.8,3.6))*vec3(.65,.57,.31)));
      float upper1=exp(-length((vOffice-vec3(4.7,18.1,3.8))*vec3(.53,.56,.48)));
      float upper2=exp(-length((vOffice-vec3(9.5,15.8,3.6))*vec3(.63,.62,.40)));
      // The deep office bays receive indirect daylight through one face.
      // Exposed trim stays outside this room-only occlusion.
      float recessed=smoothstep(.28,1.65,vOffice.z);
      float daylight=mix(.57,.11,recessed);
      outgoingLight*=mix(daylight,1.,uOfficeNight);
      vec3 spill=mix(upper1*vec3(.84,.77,.60)+upper2*vec3(.65,.73,.75),
                     desk1*vec3(1.09,.75,.49)+desk2*vec3(.71,.62,.46),historic);
      outgoingLight+=uOfficeNight*diffuseColor.rgb*spill*smoothstep(.19,.82,vOffice.z)*1.72;
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'embarcadero-office-interior';
}

function useMasonryScan(material, sample) {
  material.onBeforeCompile = shader => {
    withOfficePosition(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', sample));
  };
  material.customProgramCacheKey = () => material.name;
}

export function createOfficeFinishes() {
  const standard = (name, options = {}) => new THREE.MeshStandardMaterial({
    name: 'Harbor office '+name, roughness: .81, side: THREE.DoubleSide, vertexColors: true, ...options,
  });
  const night = {value: 0};
  const materials = {
    brick: standard('buff pressed brick'),
    stone: standard('sandstone sills and capitals'),
    metal: standard('patinated metal and sash', {metalness: .40, roughness: .46}),
    room: standard('office walls and furniture'),
    wood: standard('office joinery', {roughness: .70}),
    shade: standard('opal task shades', {emissive: 0xffdfba, emissiveIntensity: .06}),
    glow: standard('office fixtures', {emissive: 0xffdfb7, emissiveIntensity: .18}),
  };
  let probe;
  if (typeof document !== 'undefined' && document.createElementNS) {
    const loader = new THREE.TextureLoader();
    probe = loader.load(new URL('./harbor-dining-reflection.webp', import.meta.url).href);
    probe.colorSpace = THREE.SRGBColorSpace;
    const {brick,stone} = materials;
    [brick.map,brick.normalMap] = masonryTextures();
    brick.normalScale.set(.49,.49);
    useMasonryScan(brick, `
      float grain=sqrt(dot(sampledDiffuseColor.rgb,vec3(.30,.56,.14)));
      float face=smoothstep(.12,.62,grain);
      float redCast=(sampledDiffuseColor.r-sampledDiffuseColor.b)/max(.015,sampledDiffuseColor.r);
      float joint=(1.-smoothstep(.14,.45,redCast))*smoothstep(.24,.49,grain);
      float underSill=exp(-abs(vOffice.y-9.21)*7.);
      float underCap=exp(-abs(vOffice.y-14.99)*4.);
      float underBand=exp(-abs(vOffice.y-13.53)*4.8);
      float trail=.42+.23*sin(vOffice.x*3.9+.55*sin(vOffice.x*11.))+.22*sin(vOffice.x*1.21);
      float soot=trail*(.28*underCap+.18*underSill+.19*underBand);
      vec3 brickTone=mix(vec3(.50,.49,.47),vec3(1.16,1.14,1.09),face);
      diffuseColor.rgb*=mix(brickTone,vec3(.73,.73,.70),joint)*(1.-soot);`);
    stone.map=loader.load(new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url).href);
    stone.normalMap=loader.load(new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url).href);
    stone.map.colorSpace=THREE.SRGBColorSpace;
    for (const map of [stone.map,stone.normalMap]) {
      map.wrapS=map.wrapT=THREE.RepeatWrapping;
      map.repeat.set(.64,.64);
      map.anisotropy=roleAnisotropy('facade',8);
    }
    stone.normalScale.set(.38,.38);
    useMasonryScan(stone, `float grain=sqrt(dot(sampledDiffuseColor.rgb,vec3(.3,.56,.14)));
      diffuseColor.rgb*=mix(.70,1.03,smoothstep(.18,.79,grain));`);
  }
  materials.glass = officeGlass(false,probe,night);
  materials.curtain = officeGlass(true,probe,night);
  for (const material of [materials.room,materials.wood]) installInteriorLight(material,night);
  return {
    materials,
    setNight(value) {
      night.value=THREE.MathUtils.clamp(Number(value),0,1);
      materials.shade.emissiveIntensity=.06+.91*night.value;
      materials.glow.emissiveIntensity=.18+2.10*night.value;
    },
    dispose() {
      probe?.dispose();
      for (const material of Object.values(materials)) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.dispose();
      }
    },
  };
}
