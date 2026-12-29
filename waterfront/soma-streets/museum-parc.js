import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { NEAR_SIGHT_M, onNearSight } from '../air-perf/near-sight.mjs';
import { isLightMaterial, lightIntensity } from '../../src/render/lights.ts';
import { Builder } from '../south-waterfront/models.js';
import { streetXZ, thirdSurface, folsomSurface } from './grade.mjs';
import { museumShopSigns, museumRoomMaterial, thirdRetail } from './museum-retail.js';
import { museumUV, museumVolumes, westRoofY } from './museum-site.mjs';
import { runSteps } from '../air-perf/steps.mjs';

// 300 Third Street. C-2 establishes the rounded corner and stepped Folsom
// wing. C-6 resolves the window sashes, fluted piers and open upper balconies.
const stone=[.52,.465,.411], lip=[.655,.592,.521], reveal=[.185,.172,.157];
const metal=[.075,.086,.081], pavement=[.235,.229,.213], roof=[.38,.375,.36];
const point=(u,v,y)=>{const [x,z]=streetXZ(u,v);return [x,y,z];};
const noise=(a,b)=>{const h=Math.sin(a*127.1+b*311.7)*43758.5453;return h-Math.floor(h);};

function stoneMaterial() {
  const material=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.90});
  // Poly Haven Concrete Wall 004, CC0 (Charlotte Baglioni and Dario Barresi).
  // Desaturated albedo retains the photographed stains under the precast tint.
  if(typeof document!=='undefined') {
    const loader=new T.TextureLoader(), surface=url=>{
      const map=loader.load(url.href);
      map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=4;return map;
    };
    material.map=surface(new URL('./precast-color.webp',import.meta.url));
    material.map.colorSpace=T.SRGBColorSpace;
    material.normalMap=surface(new URL('./precast-normal.webp',import.meta.url));material.normalScale.set(.24,.24);
    material.roughnessMap=surface(new URL('./precast-rough.webp',import.meta.url));
  }
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 museumLocal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmuseumLocal=position;');
    shader.fragmentShader=`varying vec3 museumLocal;
      float museumHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*4375.6);}
      float museumNoise(vec2 p){
        vec2 q=floor(p), f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(museumHash(q),museumHash(q+vec2(1.,0.)),f.x),
          mix(museumHash(q+vec2(0.,1.)),museumHash(q+vec2(1.)),f.x),f.y);
      }\n`+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 wall=vec2(museumLocal.x+.41*museumLocal.z,museumLocal.y);
      float rain=museumNoise(wall*vec2(3.2,.34));
      float mottling=museumNoise(wall*.85);
      diffuseColor.rgb*=.82+.18*mottling+.13*rain;
    `);
  };
  return material;
}

function windowMaterial() {
  const size=256, image=new Uint8Array(size*size*4), lamps=new Uint8Array(image.length);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const cell=(x>>6)+4*(y>>6), s=(x%64)/63, h=(y%64)/63;
    const curtain=cell%4===1 && (s<.32 || s>.86);
    const blind=cell%5===0 && h>.28+noise(cell,3)*.55;
    const fold=curtain ? 7*Math.cos(s*58) : 0;
    const sky=9*Math.sin(2.8*h+s*.9)+4*Math.sin(8*h-s*2.1);
    const val=(curtain?170:blind?163:95)+22*h+53*noise(cell,2)+sky+fold+
      (blind?4*Math.cos(h*74):0)+2*noise(x,y);
    const warm=curtain || blind;
    const i=4*(y*size+x);
    const dark=cell===7 && h<.68 ? .68 : 1;
    image.set([(val-(warm?1:7))*dark,(val+(warm?0:3))*dark,(val+(warm?-5:6))*dark,255],i);
    const light=cell%5===1 || cell===8 ? (warm?1:.48)*(.45+.26*h+.004*fold) : .012;
    lamps.set([206*light,145*light,80*light,255],i);
  }
  function texture(bytes) {
    const t=new T.DataTexture(bytes,size,size,T.RGBAFormat);
    t.colorSpace=T.SRGBColorSpace;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;
    t.magFilter=T.LinearFilter;t.anisotropy=4;t.needsUpdate=true;return t;
  }
  const material=new T.MeshStandardMaterial({name:'Museum Parc residential glazing',vertexColors:true,map:texture(image),
    emissiveMap:texture(lamps),emissive:0xffffff,roughness:.38,metalness:.12,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.uniforms.museumNight=fcUniforms.fcNight;
    // The reflection stays on the outer glass as the view moves. Curtains
    // and blinds sit behind the sash and change position at oblique angles.
    const varyings='varying vec3 museumEye; varying vec3 museumFace;\n';
    shader.vertexShader=varyings+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      museumEye=cameraPosition-(modelMatrix*vec4(transformed,1.)).xyz;
      museumFace=mat3(modelMatrix)*objectNormal;
    `);
    shader.fragmentShader=varyings+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 eye=normalize(museumEye), face=normalize(museumFace)* (gl_FrontFacing?1.:-1.);
      vec3 tangent=vec3(face.z,0.,-face.x);
      float incidence=max(abs(dot(face,eye)),.23);
      vec2 inset=clamp(vec2(dot(eye,tangent),eye.y)/incidence,vec2(-2.),vec2(2.));
      vec2 cell=floor(vMapUv*4.), pane=fract(vMapUv*4.);
      vec2 inner=(cell+clamp(pane-inset*vec2(.13,.075),.032,.968))*.25;
      vec3 room=texture2D(map,inner).rgb;
      vec3 reflected=reflect(-eye,face);
      float sky=smoothstep(-.18,.35,reflected.y);
      float fresnel=.14+.43*pow(1.-min(1.,incidence),3.);
      vec3 streetSky=mix(vec3(.105,.129,.139),vec3(.51,.59,.64),sky);
      diffuseColor.rgb*=mix(room,streetSky,fresnel*(1.-museumNight));
    `);
    shader.fragmentShader='uniform float museumNight;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= museumNight; totalEmissiveRadiance += streetSky*fresnel*(1.-museumNight)*vColor.rgb*.39;');
  };
  return material;
}

function* model(volumes, detail, materials) {
  const masonry=new Builder(), windows=new Builder(), shops=new Builder(), uv=[];
  function pane(a,b,c,d,cell,recessed=false) {
    // An open balcony shades the glazing behind it even without shadow maps.
    windows.quad(a,b,c,d,recessed?[.24,.24,.23]:[1,1,1]);
    const u=(cell%4)/4,v=Math.floor(cell/4)/4,pad=.007;
    const corners=[[u+pad,v+pad],[u+.25-pad,v+pad],[u+.25-pad,v+.25-pad],[u+pad,v+.25-pad]];
    for(const i of [0,1,2,0,2,3])uv.push(...corners[i]);
  }
  // d is measured out from the surveyed parcel face. A bowed bay has a
  // glazed outer face on lower storeys and a recessed door behind rails above.
  function* frontage(path,length,sections,top,floors,ground,seed) {
    const lobby=12.0, head=top-(floors===12?4.15:1.50), pitch=(head-lobby)/floors;
    const at=(t,d,y)=>point(...path(t,d),y);
    const face=(left,right,outL,outR,lo,hi,color)=>masonry.quad(at(left,outL,lo),at(right,outR,lo),at(right,outR,hi),at(left,outL,hi),color);
    const shelf=(left,right,outL,outR,depth,y,color)=>masonry.quad(at(left,depth,y),at(right,depth,y),at(right,outR,y),at(left,outL,y),color);
    for(const [idx,section] of sections.entries()) {
      const [from,to,kind]=section, width=to-from;
      const curve=kind==='bay', round=kind==='corner';
      const count=curve||round ? (detail?8:4) : Math.max(1,Math.round(width/(detail?1.32:3.4)));
      for(let j=0;j<count;j++) {
        const f=j/count, g=(j+1)/count, l=from+width*f, r=from+width*g;
        const project=t=>curve?1.23*Math.sin(Math.PI*t):0;
        const d1=project(f),d2=project(g);
        const floor=Math.min(ground(l),ground(r))-.10;
        // The street glass sits in a recessed arcade below the apartments.
        const sill=floor+.37;
        if(seed!==17) {
          const shopTint=[.068+.026*noise(idx,seed),.083,.081];
          face(l,r,-.90,-.90,floor,sill,pavement);
          face(l,r,-2.25,-2.25,sill,lobby-.45,shopTint);
          shelf(l,r,-.88,-.88,-2.25,sill,pavement);
          if(detail){
            shops.quad(at(l,-.88,sill),at(r,-.88,sill),at(r,-.88,lobby-.45),at(l,-.88,lobby-.45),[1,1,1]);
            for(const t of [l,r]) {
              if((t===from || t===to) && width>3) masonry.quad(at(t,-2.26,sill),at(t,-.89,sill),at(t,-.89,lobby-.45),at(t,-2.26,lobby-.45),reveal);
            }
          }
          face(l,r,-.86,-.86,lobby-1.15,lobby-1.04,metal);
          if(detail && kind==='flat') {
            // Small displays and interior light, behind the sheltered shop glazing.
            face(l+(r-l)*.15,r-(r-l)*.18,-1.64,-1.64,sill+.32,sill+1.01,[.13+.05*noise(j,idx),.125,.105]);
            face(l+(r-l)*.12,r-(r-l)*.15,-2.20,-2.20,lobby-.85,lobby-.78,[.30,.24,.145]);
          }
          shelf(l,r,.12,.12,-2.25,lobby-.44,stone);
          face(l,r,.09,.09,lobby-.46,lobby,stone);
          if(detail && (!(curve||round) || j%2===0))face(l,Math.min(r,l+.065),-.82,-.82,floor,lobby-.43,metal);
        } else {
          face(l,r,.09,.09,lobby-.46,lobby,stone);
        }
        for(let k=0;k<floors;k++) {
          const y=lobby+k*pitch, y1=y+pitch;
          const open=(curve && k>=5+(idx%2)) || (round && k>=floors-2);
          const glassL=open?-1.26:d1-.18,glassR=open?-1.26:d2-.18;
          const cell=Math.floor(noise(seed+idx*11+Math.floor(j/2),k+17)*16);
          face(l,r,d1,d2,y,y+.53,stone);
          // Rolled, stepped precast slab noses. The lower drip groove remains
          // visible from a moving cab looking up underneath the bowed bays.
          const nose=(curve||round)?.18:.10;
          shelf(l,r,d1+nose,d2+nose,-1.34,y+.12,reveal);
          face(l,r,d1+nose,d2+nose,y+.12,y+.25,lip);
          if(detail)face(l,r,d1+.025,d2+.025,y+.25,y+.31,reveal);
          shelf(l,r,d1+nose,d2+nose,-1.34,y+.25,stone);
          shelf(l,r,d1+.04,d2+.04,-1.34,y+.53,pavement);
          pane(at(l,glassL,y+.53),at(r,glassR,y+.53),at(r,glassR,y1-.21),at(l,glassL,y1-.21),cell,open);
          face(l,r,d1,d2,y1-.21,y1,lip);
          shelf(l,r,d1+.045,d2+.045,-1.34,y1-.21,reveal);
          if(detail) {
            // Narrow sashes stay at the glass, behind projecting balcony edges.
            const end=Math.min(r,l+.054);
            face(l,end,glassL+.018,glassL+.018,y+.53,y1-.17,metal);
            face(l,r,glassL+.019,glassR+.019,y+.44+pitch*.23,y+.49+pitch*.23,metal);
          }
          if(open) {
            if(j===0 || j===count-1) {
              const t=j===0?l:r, d=j===0?d1:d2;
              masonry.quad(at(t,-1.34,y+.44),at(t,d,y+.44),at(t,d,y1-.20),at(t,-1.34,y1-.20),stone);
            }
            for(const h of detail?[.68,.90,1.14]:[1.12])
              masonry.beam(at(l,d1-.045,y+h),at(r,d2-.045,y+h),.047,.052,metal);
            if(detail && j%2===0) face(l,l+.044,d1-.044,d1-.045,y+.43,y+1.17,metal);
          }
        }
        face(l,r,0,0,head,top,stone);
        // Above the corner and its first flanking bays the photograph shows
        // a raised coping, with a broad projecting cornice and a dark soffit.
        const crown=(round && seed===4)||(idx===0 && (seed===17||seed===41));
        const cap=top+(crown?.66:.10), cornice=head+(crown?.53:.16);
        face(l,r,.035,.035,top-.04,cap,stone);
        shelf(l,r,.31,.31,-.18,cornice,reveal);
        face(l,r,.31,.31,cornice,cornice+.16,lip);
        shelf(l,r,.31,.31,-.18,cornice+.16,stone);
        face(l,r,.19,.19,cap-.16,cap,lip);
        shelf(l,r,.19,.19,-.36,cap,lip);
        if(detail) {
          face(l,r,.032,.032,head+.27,head+.34,reveal);
          face(l,r,.035,.035,top-.49,top-.42,lip);
          if(floors===12)face(l,r,.025,.025,head+1.47,head+1.52,reveal);
        }
      }
      const pier=kind==='flat'?.65:.43;
      const l=Math.max(0,from-pier*.5),r=Math.min(length,from+pier*.5);
      const cornerPier=round && seed===4;
      const tip=top+(cornerPier?1.14:.49);
      face(l,r,.13,.13,ground(from)-.1,tip,lip);
      if(cornerPier || detail) {
        // Vertical fins turn the corner continuously above the retail plinth.
        const mid=(l+r)*.5, rib=(r-l)*.28;
        const ribTop=cornerPier?tip+.14:tip-.22;
        face(mid-rib,mid+rib,.24,.24,lobby-.38,ribTop,stone);
        for(const t of [mid-rib,mid+rib])
          masonry.quad(at(t,.13,lobby-.38),at(t,.24,lobby-.38),at(t,.24,ribTop),at(t,.13,ribTop),reveal);
        shelf(mid-rib,mid+rib,.24,.24,.13,ribTop,lip);
      }
      // Side returns on the piers and dark plinths read at pedestrian height.
      for(const t of [l,r]) masonry.quad(at(t,-.90,ground(t)),at(t,.13,ground(t)),at(t,.13,top),at(t,-.90,top),stone);
      face(l,r,.15,.15,ground(from)-.12,ground(from)+.75,pavement);
      if(detail){
        face(l+.09,l+.125,.145,.145,lobby,top+.42,reveal);
        for(let y=lobby+.13;y<top-.5;y+=pitch)face(l,r,.141,.141,y,y+.035,reveal);
      }
      yield;
    }
  }

  // Fill the courtyard, secondary elevations, and the two independent roof levels.
  for(const [volumeIndex,part] of volumes.entries()) {
    const polygon=part.footprint, top=part.topY, local=polygon.map(museumUV);
    masonry.polygon(polygon,top,roof);
    for(let i=0;i<polygon.length;i++) {
      const [u,v]=local[i],[U,V]=local[(i+1)%local.length];
      const middleU=(u+U)/2, middleV=(v+V)/2;
      if((middleU<18 && middleV> -100.55 && middleV< -11.75 && Math.abs(v-V)>.5) ||
         (middleU>=17 && middleV> -13.2) ||
         (middleU>54 && middleV> -20.63 && middleU<62.3))continue;
      const length=Math.hypot(U-u,V-v);
      if(length<.15)continue;
      const seam=Math.abs(v+55.1)<.02 && Math.abs(V+55.1)<.02;
      if(seam && volumeIndex)continue;
      const base=seam?westRoofY-.05:7.0;
      const p=(t,y,d=0)=>point(u+(U-u)*t+(V-v)*d/length,v+(V-v)*t-(U-u)*d/length,y);
      masonry.quad(p(0,base),p(1,base),p(1,top),p(0,top),stone);
      if(!seam && length>2.6) {
        const n=Math.max(1,Math.round(length/3.1)),floors=volumeIndex?7:12;
        for(let row=0;row<floors;row++)for(let col=0;col<n;col++) {
          const y=12+row*(top-12.9)/floors, h=(top-12.9)/floors-.76;
          const l=(col+.075)/n,r=(col+.925)/n;
          // The counterclockwise surveyed ring has its outside to the right in u,v.
          pane(p(l,y,.065),p(r,y,.065),p(r,y+h,.065),p(l,y+h,.065),(row*11+col*3+i)%16);
        }
      }
    }
  }

  yield;

  function* straight(a,b,normal,layout,top,floors,grade,seed) {
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const path=(t,d)=>[a[0]+(b[0]-a[0])*t/length+normal[0]*d,a[1]+(b[1]-a[1])*t/length+normal[1]*d];
    const sections=layout.map(([start,end,kind])=>[start*length,end*length,kind]);
    yield* frontage(path,length,sections,top,floors,t=>grade(...path(t,0)),seed);
  }
  function* corner(cu,cv,radius,start,end,top,seed) {
    const arc=Math.abs(end-start)*radius;
    const path=(t,d)=>{const a=start+(end-start)*t/arc;return [cu+(radius+d)*Math.cos(a),cv+(radius+d)*Math.sin(a)];};
    yield* frontage(path,arc,[[0,arc/2,'corner'],[arc/2,arc,'corner']],top,12,()=>8.05,seed);
  }
  const bays=[[0,.15,'flat'],[.15,.28,'bay'],[.28,.5,'flat'],[.5,.63,'bay'],[.63,.84,'flat'],[.84,1,'bay']];
  const west=[[0,.16,'flat'],[.16,.30,'bay'],[.30,.52,'flat'],[.52,.66,'bay'],[.66,.86,'flat'],[.86,1,'bay']];
  const top=volumes[0].topY;
  yield* corner(17.4,-17.6,5.65,Math.PI,Math.PI/2,top,4);
  yield* straight([17.4,-11.95],[54.3,-11.94],[0,1],bays,top,12,thirdSurface,17);
  yield* corner(54.3,-20.53,8.59,Math.PI/2,0,top,8);
  yield* straight([11.75,-17.6],[12.76,-55.1],[-1,0],bays,top,12,folsomSurface,41);
  yield* straight([12.76,-55.1],[14.5,-58.2],[-.87,-.49],[[0,1,'flat']],westRoofY,7,folsomSurface,16);
  yield* straight([14.5,-58.2],[14.8,-90],[-1,0],west,westRoofY,7,folsomSurface,70);
  yield* straight([14.8,-90],[12.4,-100.8],[-.98,.21],[[0,.42,'bay'],[.42,1,'flat']],westRoofY,7,folsomSurface,25);

  const group=new T.Group(),center=streetXZ(36,-50);
  const room=new Builder();
  const retail=thirdRetail(masonry,shops,detail,room).translate(-center[0],-30,-center[1]);
  const signs=new T.Mesh(retail,materials.signs);signs.name='Third Street gym and restaurant signs';
  yield;
  for(const [b,mat,name] of [[masonry,materials.stone,'precast piers and bowed balconies'],[windows,materials.glass,'recessed and curved apartment windows'],[shops,materials.shops,'arcade display glass'],[room,materials.room,'sheltered shop interiors'],[room,materials.room,'illuminated shop interiors']]) {
    if(!b.triangles)continue;
    const geometry=b.geometry();
    yield;
    geometry.translate(-center[0],-30,-center[1]);
    if(b===masonry) {
      const {position:{array:pos,count},normal:{array:normal}}=geometry.attributes, coords=new Float32Array(2*count);
      for(let i=0;i<count;i++) {
        const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2];
        const nx=normal[3*i],nz=normal[3*i+2];
        const horizontal=Math.abs(normal[3*i+1])>.7;
        coords[2*i]=(horizontal?x:nz*x-nx*z)/2.0;coords[2*i+1]=(horizontal?z:y)/2.0;
      }
      geometry.setAttribute('uv',new T.BufferAttribute(coords,2));
    }
    if(b===windows)geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const mesh=new T.Mesh(geometry,mat);mesh.name='Museum Parc '+name;mesh.castShadow=b!==shops;mesh.receiveShadow=true;group.add(mesh);
    yield;
  }
  group.add(signs);
  return group;
}

/** Returns the records of the buildings that it stands in for. */
export const addMuseumParc=(...given)=>runSteps(museumParcSteps(...given));
/** The same in steps (air-perf/steps.mjs): most starts are more than a mile away and build it later (air-perf/start-queue.js). */
export function* museumParcSteps(parent,world,initialFocus,load=loadShell) {
  const source=world.tiles.find(tile=>tile.museumSource)?.museumSource;
  if(!source)return [];
  const volumes=museumVolumes(source),center=streetXZ(36,-50);
  const materials={stone:stoneMaterial(),glass:windowMaterial(),signs:museumShopSigns(),room:museumRoomMaterial(),room:museumRoomMaterial(),
    shops:new T.MeshStandardMaterial({color:0x9aafb4,roughness:.22,metalness:.16,transparent:true,opacity:.205,depthWrite:false,side:T.DoubleSide,forceSinglePass:true})};
  yield;
  const lod=new T.LOD();lod.name='Museum Parc · 300 Third';lod.position.set(center[0],30,center[1]);
  lod.addLevel(yield* model(volumes,true,materials),0);lod.addLevel(yield* model(volumes,false,materials),245,.12);
  parent.add(lod);
  // Nearby starts preload the textured shell. For distant starts, somebody who comes near sees the
  // procedural LOD first and fetches it (11.6 MB); a look over the city from a hilltop does not.
  if (!initialFocus || Math.hypot(initialFocus.x-center[0],initialFocus.z-center[1])<NEAR_SIGHT_M) load(lod);
  else onNearSight(lod.levels.map(({object})=>object.children.find(child=>child.isMesh)),lod.position,NEAR_SIGHT_M,()=>load(lod));
  return [source];
}

// museum-parc.glb: the textured shell and the Third Street arcade. Root nodes LOD0 and LOD1.
// File frame: origin streetXZ(0,0) at y 0, +X = +u, +Z = -v, Y = world height.
// The procedural levels above stay as the placeholder until the file is ready.
const shellUrl=new URL('./museum-parc.glb',import.meta.url);

// Every emissive material in the file is named light_*. Material extras fcLight = [day, night]
// gives its emissive level; without it the level is 0 by day and the NightLights level at night.
// Nodes with extras nightLight fade out by day.
function shellMaterial(material,nightOnly) {
  for(const key of ['map','normalMap','roughnessMap','aoMap','emissiveMap'])if(material[key])material[key].anisotropy=8;
  const glow=material.emissive&&material.emissive.r+material.emissive.g+material.emissive.b>0;
  if(!isLightMaterial(material.name)||!glow)return;
  const [day,night]=Array.isArray(material.userData.fcLight)?material.userData.fcLight:[0,lightIntensity(material.name,1)];
  material.emissiveIntensity=1;
  material.onBeforeCompile=shader=>{
    shader.uniforms.museumNight=fcUniforms.fcNight;
    shader.fragmentShader='uniform float museumNight;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance*=mix(${Number(day).toFixed(4)},${Number(night).toFixed(4)},museumNight);
      ${nightOnly?'diffuseColor.a*=smoothstep(.35,.65,museumNight);':''}`);
  };
  material.customProgramCacheKey=()=>`museum-shell-${day}-${night}-${nightOnly}`;
}

function loadShell(lod) {
  if(typeof document==='undefined')return;
  createGltfLoader().load(shellUrl.href,gltf=>{
    const levels=['LOD0','LOD1'].map(name=>gltf.scene.getObjectByName(name));
    if(levels.some(level=>!level))return;
    const done=new Set();
    gltf.scene.traverse(node=>{
      if(!node.isMesh)return;
      let nightOnly=false, quiet=false;
      for(let up=node;up;up=up.parent){nightOnly||=up.userData.nightLight===true;quiet||=/glass|signs|glow/i.test(up.name);}
      node.castShadow=!quiet&&!node.material.transparent;node.receiveShadow=!nightOnly;
      if(nightOnly)node.renderOrder=2;
      if(!done.has(node.material)){done.add(node.material);shellMaterial(node.material,nightOnly);}
    });
    const [x,z]=streetXZ(0,0), placeholder=lod.children.slice();
    lod.levels.length=0;lod.clear();
    levels.forEach((level,index)=>{
      const frame=new T.Group();frame.name='Museum Parc shell '+level.name;
      frame.position.set(x-lod.position.x,-lod.position.y,z-lod.position.z);frame.rotation.y=-Math.atan2(47.59,46.63);
      frame.add(level);
      if(index)lod.addLevel(frame,245,.12);else lod.addLevel(frame,0);
    });
    placeholder.forEach(group=>group.traverse(node=>node.geometry?.dispose()));
  });
}
