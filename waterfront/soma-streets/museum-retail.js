// Third Street frontage. DPI Retail's frontal and oblique photographs and its
// leasing plan place Chaat Corner beside the folded Crunch Fitness canopy.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { fcUniforms } from '../../src/render/materials.ts';
import { Builder } from '../south-waterfront/models.js';
import { streetXZ, thirdSurface } from './grade.mjs';

const angle=Math.atan2(47.59,46.63), front=-11.95;
const teal=[.046,.144,.151], trim=[.105,.111,.105], plinth=[.14,.137,.116];
const wood=[.19,.116,.066], wall=[.49,.444,.35], soffit=[.28,.284,.257];
const bands={gym:[0,0,768,96],restaurant:[0,100,768,96],menu:[0,200,768,96],
  green:[0,300,768,96],address:[520,400,248,97],gymDoor:[0,400,256,96],rates:[260,400,251,112],parking:[800,0,159,512]};

export function museumShopSigns() {
  const material=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.61});
  if(typeof document!=='undefined') {
    const map=new T.TextureLoader().load(new URL('./museum-shop-signs.webp',import.meta.url).href);
    map.colorSpace=T.SRGBColorSpace;map.anisotropy=roleAnisotropy('sign',8);material.map=material.emissiveMap=map;
    material.emissive.setScalar(.12);
  }
  return material;
}

// Fixtures illuminate the interior surfaces with a baked falloff. This keeps
// the local warmth visible through real glass without per-window point lights.
export function museumRoomMaterial() {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.70,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.museumNight=fcUniforms.fcNight;
    shader.vertexShader='varying vec3 shopWorld;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nshopWorld=(modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader='varying vec3 shopWorld; uniform float museumNight;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      vec2 delta=shopWorld.xz-vec2(-460.67,1300.29);
      float u=dot(delta,vec2(.699865,.714275));
      float v=dot(delta,vec2(.714275,-.699865))+11.95;
      float span=u<31.8?8.85:u<39.85?7.95:5.24;
      float start=u<31.8?22.90:u<39.85?31.85:39.90;
      float lampU=(fract((u-start)*3./span)-.5)*span/3.;
      float range2=dot(vec3(lampU,v+2.78,shopWorld.y-10.57),vec3(lampU,v+2.78,shopWorld.y-10.57));
      float pool=1./(1.+1.85*range2);
      // The garage is lit from a long fixture over its opening.
      if(u>45.25)pool=.60/(1.+.72*(v+3.48)*(v+3.48)+.63*(shopWorld.y-10.3)*(shopWorld.y-10.3));
      if(u<22.8)pool*=.35;
      float grain=.96+.04*sin(u*64.+6.*sin(shopWorld.y*.9));
      totalEmissiveRadiance+=vColor.rgb*vec3(1.,.64,.32)*grain*(.14+pool*1.28)*(1.+.65*museumNight);
    `);
  };
  return mat;
}

// Coordinates along the shop row and out from the parcel. Dimensions behind
// the windows are visual estimates; all fitted pieces stay inside the shell.
export function thirdRetail(frame,glass,detail,room) {
  const prints=new Builder(), uv=[], top=11.55, site=thirdSurface(35,front);
  const at=(u,d,y)=>{const [x,z]=streetXZ(u,front+d);return [x,y,z];};
  const box=(u,d,y,width,height,depth,color)=>{
    const [x,,z]=at(u,d,y);
    (d<-.95?room:frame).box(x,y,z,width,height,depth,angle,color);
  };
  const panel=(builder,l,r,d,y,h,col)=>builder.quad(at(r,d,y),at(l,d,y),at(l,d,y+h),at(r,d,y+h),col);
  function print(key,l,r,d,y,h) {
    panel(prints,l,r,d,y,h,[1,1,1]);
    const [x,row,w,height]=bands[key],left=(x+1)/1024,right=(x+w-1)/1024,
      low=1-(row+height-1)/512,high=1-(row+1)/512;
    uv.push(left,low,right,low,right,high,left,low,right,high,left,high);
  }
  // The corner lobby and restaurant have deep reveals and darker granite at
  // knee height. The restaurant's brass transom continues across shop bays.
  box(35.85,-2.02,site-.12,36.9,.13,4.25,plinth);
  box(35.85,-2.0,top-.19,36.9,.19,4.3,soffit);
  box(31.37,-4.10,site,27.85,top-site,.12,[.33,.191,.105]);
  for(const u of [17.45,22.8,45.25,54.22])box(u,-2.05,site,.16,top-site,4.05,wall);
  const groups=[[17.55,22.72],[22.90,31.75],[31.85,39.8],[39.90,45.14]];
  for(const [l,r] of groups) {
    const mid=(l+r)*.5,span=r-l,restaurant=l>22;
    box(mid,-.70,site,span,.70,.25,plinth);
    box(mid,-.68,site+.69,span,.09,.31,soffit);
    box(mid,-.78,top-.51,span,.30,.14,restaurant?[.245,.185,.096]:trim);
    panel(glass,l,r,-.84,site+.78,top-site-1.35,[1,1,1]);
    if(!detail)continue;
    const panes=Math.round(span/1.62);
    for(let j=0;j<=panes;j++)box(l+j*span/panes,-.78,site+.75,.048,top-site-1.23,.085,trim);
    box(mid,-.79,site+1.1,span,.04,.08,trim);
    if(!restaurant) {
      box(mid,-1.65,site+.02,span-.5,2.52,.13,[.075,.09,.094]);
      box(mid,-1.55,site+.16,.06,2.24,.07,trim);
      print('address',mid-.77,mid+.77,-1.55,site+2.18,.22);continue;
    }
    print(l<25?'address':l<33?'restaurant':'menu',l+.12,r-.12,-.69,top-.47,.23);
    // Pendants, booths, dining tables and a service counter sit behind the
    // glazing. Their changing overlap with the posts reads from a passing cab.
    box(mid,-3.46,site+.28,span-.42,.87,.58,wood);
    box(mid,-3.46,site+1.14,span-.35,.08,.68,[.36,.305,.221]);
    for(let j=0;j<3;j++){
      const u=l+(j+.5)*span/3;
      box(u,-2.08,site+.72,.95,.075,.65,[.32,.224,.135]);
      box(u,-2.08,site,.09,.72,.09,trim);
      for(const side of [-1,1]){
        box(u+side*.65,-2.09,site+.40,.40,.10,.46,wood);
        box(u+side*.82,-2.09,site+.39,.065,.48,.46,wood);
      }
      box(u,-2.78,top-.83,.025,.64,.025,trim);
      const cx=at(u,-2.78,top-1.00);
      room.column(cx[0],cx[2],top-1.00,top-.83,.16,.065,10,[.73,.42,.17]);
      room.column(cx[0],cx[2],top-1.023,top-.982,.14,.145,10,[1.40,1.14,.72]);
      // Recessed back bar with individual shelves and vessels seen off axis.
      box(u,-3.92,site+1.42,span/3-.12,.065,.33,wood);
      box(u,-3.92,site+1.98,span/3-.12,.065,.33,wood);
      for(let n=0;n<4;n++) {
        const station=u+(n-1.5)*.25,px=at(station,-3.82,0);
        const glaze=[[.43,.16,.071],[.32,.35,.245],[.56,.42,.249],[.25,.126,.082]][n];
        room.column(px[0],px[2],site+1.47,site+1.63+.16*((j+n)%3),.07,.053,7,glaze);
      }
      const plate=at(u,-2.10,0);
      room.column(plate[0],plate[2],site+.800,site+.828,.117,.139,10,[.71,.70,.59]);
    }
    print('green',mid-.91,mid+.91,-1.06,site+1.82,.32);
  }
  const l=45.34,r=54.15,mid=(l+r)/2,canopy=top-.58;
  // The lit garage mouth and set-back gym door share a canopy. Its teal
  // ribs fan from the entrance to a wide chalk-white leading edge.
  box(l+1.85,-3.77,site,3.7,top-site,.15,wall);
  box(l+1.67,-2.75,site,2.85,2.68,.15,teal);
  panel(glass,l+.49,l+2.84,-2.63,site+.13,2.29,[1,1,1]);
  box(l+1.66,-2.58,site+.13,.055,2.30,.07,trim);
  box(l+3.45,-2.81,site,.22,top-site,2.18,wall);
  // Build the view down the parking passage, including its side walls,
  // expansion joints, ceiling fixtures and protective yellow bollard.
  const tunnel=r-2.56;
  box(tunnel,-5.57,site-.025,4.80,.07,5.76,[.14,.135,.115]);
  box(tunnel,-8.46,site,4.8,2.75,.12,[.058,.050,.038]);
  for(const u of [tunnel-2.37,tunnel+2.37])box(u,-5.40,site,.13,2.77,6.17,[.45,.43,.354]);
  box(tunnel,-5.48,site+2.69,4.88,.12,6.0,[.49,.456,.355]);
  for(const d of [-3.3,-5.5,-7.65])box(tunnel,d,site+2.62,2.02,.06,.11,[1.18,1.05,.68]);
  const bollard=at(r-.55,-.90,site);
  frame.column(bollard[0],bollard[2],site+.01,site+.97,.079,.079,10,[.79,.55,.055]);
  frame.column(bollard[0],bollard[2],site+.68,site+.76,.081,.081,10,trim);
  print('gymDoor',l+.62,l+2.70,-2.48,site+2.13,.25);
  box(tunnel-2.20,-1.18,site+.42,.74,.78,.13,teal);
  print('rates',tunnel-2.54,tunnel-1.86,-1.105,site+.51,.62);
  // Panel joints, door hardware and the clearance strip break up the entrance
  // at the distance a player sees from the sidewalk.
  for(let i=0;i<4;i++)box(tunnel+2.29,-5.40,site+.34+i*.51,.018,.017,5.98,[.25,.239,.193]);
  for(const u of [l+.52,l+1.62,l+2.81])box(u,-2.56,site+.12,.053,2.34,.06,trim);
  for(const u of [l+1.52,l+1.77])box(u,-2.51,site+1.04,.035,.37,.06,[.51,.49,.43]);
  box(r-2.15,-2.69,site+2.26,3.30,.08,.14,[.93,.78,.48]);
  for(const u of [l,l+1.1,mid,r-1.1,r]) {
    frame.beam(at(mid,-.18,canopy-.48),at(u,1.61,canopy-.18),.092,.108,teal);
  }
  frame.quad(at(l,-.16,canopy+.25),at(r,-.16,canopy+.25),at(r,1.60,canopy-.12),at(l,1.60,canopy-.12),[.68,.67,.624]);
  box(mid,1.62,canopy-.26,r-l,.44,.15,[.77,.75,.70]);
  print('gym',l+.035,r-.035,1.70,canopy-.25,.42);
  box(r+.03,.31,site+2.45,.42,2.05,.31,teal);
  print('parking',r-.16,r+.22,.48,site+2.48,1.99);
  const geometry=prints.geometry();geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  return geometry;
}
