import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { SKY_PARS, SKY_FUNCS } from '../art/sky.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const textureFiles = {
  cloth: [
    new URL('../marina-houses/textures/canvas-plain_albedo.webp',import.meta.url),
    new URL('../marina-houses/textures/canvas-plain_normal.webp',import.meta.url),
  ],
  plaster: [
    new URL('../marina-houses/textures/plaster-ornament_albedo.webp',import.meta.url),
    new URL('../marina-houses/textures/plaster-ornament_normal.webp',import.meta.url),
  ],
  wood: [
    new URL('../marina-houses/textures/trim-painted-wood_albedo.webp',import.meta.url),
    new URL('../marina-houses/textures/trim-painted-wood_normal.webp',import.meta.url),
  ],
};

function localShader(material,name,modify) {
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 vBulkhead;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBulkhead=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vBulkhead;');
    modify(shader);
  };
  material.customProgramCacheKey=()=>name;
}

function finishMaterials(skyUniforms,entrance){
  const mat=(name,opts={})=>new T.MeshStandardMaterial({name:'Bulkhead '+name,vertexColors:true,roughness:.84,side:T.DoubleSide,...opts});
  const materials={
    plaster:mat('troweled plaster'),wood:mat('painted door joinery',{roughness:.59}),
    hardware:mat('painted iron and rubbed brass',{metalness:.39,roughness:.47}),
    room:mat('shadowed reveal'),leaf:mat('clipped planter foliage',{color:0xbfc2a3,roughness:.96,alphaTest:.22,alphaToCoverage:true}),
    spill:mat('indirect upper room light',{emissive:0xffcf94,emissiveIntensity:0}),
    glass:new T.MeshPhysicalMaterial({name:'Bulkhead smoke-grey clerestory glass',color:0xc0ccd0,
      roughness:.085,clearcoat:.56,clearcoatRoughness:.11,metalness:.10,vertexColors:true,
      transparent:true,opacity:.47,depthWrite:false,forceSinglePass:true,side:T.DoubleSide}),
  }, night={value:0};
  if(entrance){
    materials.cloth=mat('tensioned black canvas',{roughness:.94});
    materials.lamp=mat('lantern glass',{emissive:0xffcf83,emissiveIntensity:0,roughness:.37});
    materials.paper=mat('paper and ink',{roughness:.85});
    materials.vestibule=mat('dark vestibule',{roughness:.84,emissive:0xe4b074,emissiveIntensity:0});
    materials.entryGlass=new T.MeshPhysicalMaterial({name:'Bulkhead sheltered door glass',color:0x8da3aa,
      side:T.DoubleSide,roughness:.12,metalness:.21,transparent:true,opacity:.33,depthWrite:false,forceSinglePass:true});
  }
  const textures=[];
  if (typeof document !== 'undefined' && document.createElementNS) {
    const loader=new T.TextureLoader();
    const leaves=loader.load(CITY_ASSET_ROOT+'textures/vegetation/leaf-atlas-broadleaf.webp');
    leaves.colorSpace=T.SRGBColorSpace;
    leaves.flipY=false;
    leaves.anisotropy=6;
    materials.leaf.map=leaves;
    textures.push(leaves);
    for(const [name,urls] of Object.entries(textureFiles)){
      if(!materials[name])continue;
      const [map,normal]=urls.map(u=>loader.load(u.href)); textures.push(map,normal);
      map.colorSpace=T.SRGBColorSpace;
      for(const t of [map,normal]){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=roleAnisotropy('facade',6);}
      materials[name].map=map;materials[name].normalMap=normal;
      materials[name].normalScale.setScalar(name==='plaster'?.36:.28);
    }
  }
  localShader(materials.plaster,entrance?'pier-entry-plaster':'pier-wing-plaster',shader=>{
    // Salt darkens the skirting and sheltered cast-stone returns. The patches of
    // damp follow the grade and ease out at different heights along the same wall.
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float skirt=2.75+.079*sin(vBulkhead.x*1.21)+.031*sin(vBulkhead.x*3.7);
      float damp=1.-smoothstep(skirt,skirt+.49+.08*sin(vBulkhead.x*2.3),vBulkhead.y);
      diffuseColor.rgb*=mix(vec3(1.),vec3(.72,.71,.68),damp);
      diffuseColor.rgb*=1.-.11*smoothstep(.02,.31,vBulkhead.z);
    `);
    if(entrance){
      shader.uniforms.uPierEntryNight=night;
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uPierEntryNight;')
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          float u=min(abs(vBulkhead.x-12.69),abs(vBulkhead.x-20.10));
          float h=vBulkhead.y-6.27;
          float pool=exp(-1.48*u*u-.94*h*h);
          float away=1.-smoothstep(.06,.94,abs(vBulkhead.z));
          totalEmissiveRadiance+=vec3(.77,.48,.20)*pool*away*uPierEntryNight;
        `);
    }
  });
  localShader(materials.spill,'pier-wing-ambient-falloff',shader=>{
    if(entrance)shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=vec3(.18,.23,.28);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      // Pool from a shielded off-axis source: the opposite corner and sill
      // fall into shadow. The angled return catches less light than the rear.
      vec2 p=vBulkhead.xy-vec2(3.38,10.94);
      float pool=exp(-dot(p*p,vec2(.26,.39)));
      float cutoff=smoothstep(-.28,.42,vBulkhead.y-9.77-.25*(vBulkhead.x-1.55));
      float inRoom=smoothstep(.90,1.95,vBulkhead.z);
      float wash=.075+pool*(.32+.84*cutoff)*(.34+.66*inRoom);
      totalEmissiveRadiance*=wash;
    `);
  });
  if(entrance){
    localShader(materials.room,'pier-entry-sheltered-rooms',shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float behindUpper=step(9.52,vBulkhead.y)*step(vBulkhead.x,10.2)*step(.30,vBulkhead.z);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.17,.24,.32),behindUpper);
      `);
    });
    materials.entryGlass.onBeforeCompile=shader=>{
      shader.uniforms.uEntryNight=night;
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uEntryNight;')
        .replace('#include <opaque_fragment>',`
          vec3 eye=normalize(vViewPosition);
          float grazing=pow(1.-abs(dot(normal,eye)),2.);
          // The textile canopy cuts off overhead sky. Reflection is a cool,
          // weak street band, allowing both inner jambs and posted paper to read.
          vec3 sheltered=vec3(.042,.060,.077);
          #ifdef USE_ENVMAP
            sheltered+=getIBLRadiance(eye,normal,.24)*vec3(.13,.17,.20);
          #endif
          outgoingLight=mix(sheltered,sheltered*.23,uEntryNight);
          diffuseColor.a=mix(.15+.24*grazing,.065+.13*grazing,uEntryNight);
          #include <opaque_fragment>
        `);
    };
    materials.entryGlass.customProgramCacheKey=()=>'pier-door-under-canopy';
    localShader(materials.vestibule,'pier-vestibule-side-light',shader=>{
      shader.uniforms.uEntryNight=night;
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uEntryNight;')
        .replace('#include <color_fragment>',`#include <color_fragment>
          diffuseColor.rgb*=mix(vec3(.10,.16,.21),vec3(.53,.49,.42),uEntryNight);
        `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        vec2 delta=(vBulkhead.xy-vec2(17.55,6.16))*vec2(1.28,.74);
        float light=.035+.46*exp(-dot(delta,delta));
        totalEmissiveRadiance*=light;
      `);
    });
  }
  const useSky=!!skyUniforms?.tCloud;
  materials.glass.onBeforeCompile=shader=>{
    shader.uniforms.uPierNight=night;
    if(useSky)Object.assign(shader.uniforms,skyUniforms);
    const sky=useSky?SKY_PARS+SKY_FUNCS:'';
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uPierNight;\n'+sky)
      .replace('#include <opaque_fragment>',`
        vec3 eye=normalize(vViewPosition);
        float grazing=pow(1.-abs(dot(normal,eye)),2.);
        vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
        vec3 street=outgoingLight;
        #ifdef USE_ENVMAP
          street=getIBLRadiance(eye,normal,.1);
        #endif
        // A standing player sees SF's sky in these high windows. Sample the same
        // directional sky and moving clouds as the driving camera. Near the
        // horizon the actual scene reflection supplies the darker street band.
        ${useSky?`vec3 skyColour=fcSkyBase(reflected);
          vec4 high=fcHighClouds(reflected),low=fcLowClouds(reflected,.35);
          skyColour=mix(mix(skyColour,high.rgb,high.a),low.rgb,low.a);`:
          `vec3 skyColour=mix(vec3(.46,.55,.63),vec3(.09,.25,.51),smoothstep(.015,.65,reflected.y));`}
        float openSky=smoothstep(.035,.19,reflected.y);
        vec3 reflection=mix(.25*street,skyColour*vec3(.60,.68,.75),openSky);
        float dayAlpha=.79+.15*grazing;
        ${entrance?`// Near-normal rays mostly transmit through this dark sash, while
          // oblique rays along the Embarcadero carry much stronger sky reflection.
          float angle=smoothstep(.08,.50,1.-abs(dot(normal,eye)));
          reflection*=mix(.063,.95,angle);
          dayAlpha=mix(.64,.87,angle);`:''}
        outgoingLight=mix(reflection,reflection*.15,uPierNight);
        diffuseColor.a=mix(dayAlpha,.095+.15*grazing,uPierNight);
        #include <opaque_fragment>
      `);
  };
  materials.glass.customProgramCacheKey=()=>'smoked-bulkhead-high-glass-'+Number(useSky)+'-'+Number(entrance);
  return {materials,textures,night};
}

export function finishPierWing(group,builders,leaves,skyUniforms,entrance=false){
  const {materials,textures,night}=finishMaterials(skyUniforms,entrance);
  const geometry=new Map([...builders].map(([name,builder])=>[name,builder.geometry()]));
  geometry.set('leaf',leaves);
  for(const [name,geo] of geometry){
    const {position,normal}=geo.attributes;
    if(name in textureFiles){
      const uv=new Float32Array(position.count*2);
      const metres=name==='plaster'?2.5:name==='cloth'?.67:1.15;
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
        const nx=normal.getX(i),nz=normal.getZ(i),level=Math.hypot(nx,nz);
        uv[2*i]=(level>.02?(x*nz-z*nx)/level:x)/metres;
        uv[2*i+1]=(level>.02?y:z)/metres;
      }
      geo.setAttribute('uv',new T.BufferAttribute(uv,2));
    }
    geo.computeBoundingSphere();
    const mesh=new T.Mesh(geo,materials[name]);
    mesh.name=mesh.material.name; mesh.receiveShadow=true; mesh.castShadow=name!=='glass';
    group.add(mesh);
  }
  group.userData.setNight=value=>{
    night.value=T.MathUtils.clamp(value,0,1);
    materials.spill.emissiveIntensity=1.48*night.value;
    if(entrance){
      materials.lamp.emissiveIntensity=2.2*night.value;
      materials.vestibule.emissiveIntensity=night.value;
    }
  };
  group.userData.dispose=()=>{
    for (const child of group.children) child.geometry.dispose();
    for (const material of Object.values(materials)) material.dispose();
    for (const texture of textures) texture.dispose();
  };
  return group;
}
