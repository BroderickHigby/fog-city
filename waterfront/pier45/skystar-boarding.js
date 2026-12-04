// The ride deck is level on trailer frames. Roof, fence and pavement outlines
// follow SF's 2025 8 cm aerial; the Wharf operator photographs show the blue
// skirt, clear fan roof, red letters, open gate, and the west equipment tent.
import * as T from 'three';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {CITY_ASSET_ROOT} from '../asset-root.mjs';
import {WHEEL} from './wharf-wheels.js';

const cos=Math.cos(WHEEL.heading), sin=Math.sin(WHEEL.heading);
export const boardingWorld=(u,v)=>[WHEEL.x+cos*u+sin*v,WHEEL.z-sin*u+cos*v];
function local(x,z){const dx=x-WHEEL.x,dz=z-WHEEL.z;return [cos*dx-sin*dz,sin*dx+cos*dz];}
const up=[0,1,0], white=rgb('#e3e2dc'), aluminum=rgb('#b6bbbf'), dark=rgb('#44494e');
const navy=rgb('#223985'), deckGray=rgb('#afb2b7'), skirt=rgb('#29449b'), back=rgb('#b3b4b0');
const fenceGreen=rgb('#3e514b'), forest=rgb('#526059'), offWhite=rgb('#dad9d3');
const platform=.99, front=9.85, rear=-2.7, left=-9.50, right=9.55;
const ramp={left:-12.06,right:-9.58,lo:0,hi:10.92};
const stairLeft=-1.69,stairRight=1.69,stairEnd=11.57,stairSteps=5;
const rectangle=(x0,z0,x1,z1)=>[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
// The through lane runs immediately north of this irregular leased parcel.
const lot=[[-20.32,-7.55],[25.1,-7.62],[25.32,-.46],[25.92,1.17],[27.70,3.10],
  [32.46,5.79],[29.5,9.1],[25.14,10.04],[12.40,12.55],[-15.82,18.14]];
const serviceFence=[
  [[-16.84,9.80],[-19.85,-6.98],[23.90,-7.13],[24.64,-.58],[25.51,1.85]],
  [[12.38,11.95],[12.25,4.45],[13.11,4.45]]
];

// Jefferson & Powell F-line wayside platform. Endpoints follow the narrow
// double rail in the 2025 orthophoto, rotated independently of the wheel.
const stopLength=13.48, stopWidth=1.45, stopLanding=10.15;
const stopA=[-8.49,21.17],stopCos=.98278,stopSin=-.18479;
const stopPoint=(t,n)=>[stopA[0]+t*stopCos-n*stopSin,stopA[1]+t*stopSin+n*stopCos];
function stopSurface(t,grade){
  const [x,z]=stopPoint(t,0);
  return grade(x,z)+.025+.80*Math.min(1,Math.max(0,t/stopLanding));
}
function buildWayside(kit,grade){
  const concrete=rgb('#b8b4a7'), edge=rgb('#dbc358'),rail=rgb('#32726e');
  const at=(t,n,y)=>{const [u,v]=stopPoint(t,n);return [u,y,v];};
  const surface=(t,n,dy=0)=>at(t,n,stopSurface(t,grade)+dy);
  for(const [a,b] of [[0,stopLanding],[stopLanding,stopLength]]){
    const h=stopWidth/2;
    kit.quadFacing(surface(a,-h),surface(b,-h),surface(b,h),surface(a,h),concrete,up);
    for(const n of [-h,h])kit.panel(surface(a,n),surface(b,n),at(b,n,grade(...stopPoint(b,n))-.04),at(a,n,grade(...stopPoint(a,n))-.04),concrete);
  }
  const end=stopLength,half=stopWidth/2;
  kit.panel(surface(end,-half),surface(end,half),at(end,half,grade(...stopPoint(end,half))),at(end,-half,grade(...stopPoint(end,-half))),concrete);
  kit.quadFacing(surface(stopLanding,half-.28,.012),surface(end,half-.28,.012),surface(end,half,.012),surface(stopLanding,half,.012),edge,up);
  for(const n of [-half,half]){
    const end=n<0?stopLength:stopLanding,segments=n<0?[0,stopLanding,stopLength]:[0,stopLanding];
    for(const dy of [.58,.94])for(let i=1;i<segments.length;i++){
      kit.rod(surface(segments[i-1],n,dy),surface(segments[i],n,dy),.035,rail,7);
    }
    const count=Math.ceil(end/1.4);
    for(let i=0;i<=count;i++){
      const t=end*i/count;kit.rod(surface(t,n),surface(t,n,.94),.035,rail,7);
    }
  }
  for(const dy of [.58,.94])kit.rod(surface(end,-half,dy),surface(end,half,dy),.035,rail,7);
  kit.rod(surface(end,half),surface(end,half,.94),.035,rail,7);
}
function lotMaterial(){
  const mat=new T.MeshStandardMaterial({color:'#9e9c95',roughness:.96,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  if(typeof document!=='undefined' && document.createElementNS){
    new T.TextureLoader().load(CITY_ASSET_ROOT+'textures/surfaces/asphalt_albedo.webp',tex=>{
      tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;mat.map=tex;mat.color.set('#c9c5bd');mat.needsUpdate=true;
    });
  }
  return mat;
}
function mesh(builder,mat,name){
  const result=new T.Mesh(builder.geometry(),mat);
  result.name=name;result.receiveShadow=result.castShadow=true;return result;
}
function buildTerminal(detail,groundLocal){
  const kit=new Builder(),sheet=new Builder(),letters=new Builder();
  buildWayside(kit,groundLocal);
  function box(x,z,w,d,y,h,col){kit.box(x,y,z,d,w,h,0,col,{bottom:true});}
  const rod=(a,b,r,c,sides=6)=>kit.rod(a,b,r,c,sides);
  function platformEdge(a,b,y0,y1){
    const ax=a[0],az=a[1],bx=b[0],bz=b[1],length=Math.hypot(ax-bx,az-bz);
    rod([ax,y0+1.03,az],[bx,y1+1.03,bz],.048,white);
    rod([ax,y0+.15,az],[bx,y1+.15,bz],.034,aluminum);
    const n=Math.max(1,Math.round(length/(detail?.21:1.0)));
    for(let i=0;i<=n;i++){
      const t=i/n,x=ax+(bx-ax)*t,z=az+(bz-az)*t,y=y0+(y1-y0)*t;
      const heavy=i===0||i===n||i%7===0;
      kit.cylinder(x,y+.04,z,heavy?.039:.019,1.0,heavy?white:aluminum,detail?5:4);
    }
  }
  // Undercarriage trailers and bearing pads remain visible through the sides.
  for(const x of [-9.72,-4.85,0,4.85,9.72]){
    box(x,-1.07,1.65,10.65,.32,.38,aluminum);
    for(const z of [-5.28,4.65]){
      box(x,z,1.43,1.16,.04,.16,dark);box(x,z,.54,.55,.20,.20,aluminum);
    }
  }
  // Give each leg a low jack stool and a concrete bearing pad on the tarmac.
  for(const x of [-9.75,9.75])for(const z of [-5.25,5.25]){
    box(x,z,2.16,1.70,.03,.24,back);box(x,z,1.43,1.14,.27,.33,aluminum);
  }
  const ring=rectangle(left,rear,right,front);
  kit.prism(ring,.10,platform,skirt,{top:deckGray});
  kit.prism(ring,platform-.11,platform,aluminum,{top:deckGray});
  // The front stair and the two wheelchair ramp landings stay accessible.
  platformEdge([left,front],[stairLeft,front],platform,platform);
  platformEdge([stairRight,front],[right,front],platform,platform);
  platformEdge([right,front],[right,2.25],platform,platform);
  platformEdge([left,rear],[left,-.35],platform,platform);
  const lg=groundLocal(ramp.left,ramp.hi);
  box((ramp.left+ramp.right)/2,-.26,ramp.right-ramp.left,.58,platform-.17,.17,deckGray);
  const top=(u,v,y)=>[u,y,v];
  const ramps=[top(ramp.left,ramp.lo,platform),top(ramp.right,ramp.lo,platform),top(ramp.right,ramp.hi,lg),top(ramp.left,ramp.hi,lg)];
  kit.quadFacing(...ramps,deckGray,up);
  for(const u of [ramp.left,ramp.right]){
    kit.panel(top(u,0,platform-.14),top(u,0,platform),top(u,ramp.hi,lg),top(u,ramp.hi,lg-.08),navy);
    platformEdge([u,ramp.lo],[u,ramp.hi],platform,lg);
  }
  const sg=groundLocal(0,stairEnd);
  for(let i=0;i<stairSteps;i++){
    const z=front+(stairEnd-front)*(i+.5)/stairSteps,h=platform+(sg-platform)*(i+1)/(stairSteps+1);
    box(0,z,stairRight-stairLeft,(stairEnd-front)/stairSteps+.003,sg-.08,h-sg+.08,deckGray);
    box(0,z+.5*(stairEnd-front)/stairSteps-.018,stairRight-stairLeft,.046,h,.013,white);
  }
  for(const x of [stairLeft,stairRight])platformEdge([x,front],[x,stairEnd],platform,sg);

  // The operator canopy is an elliptical fan in plan with a raised arch at the
  // front. Its clear panes and tubular leading edge are independent surfaces.
  const sections=detail?20:12;
  function canopy(t,leading){
    const arc=Math.sin(Math.PI*t),x=-9.42+18.84*t;
    return leading ? [x*1.022,2.34+2.38*arc,9.90+2.29*arc] : [x*.91,3.18+.27*arc,5.16];
  }
  const centerRib=rgb('#b1b4b5');
  for(let i=0;i<sections;i++){
    const a=canopy(i/sections,false),b=canopy((i+1)/sections,false);
    const c=canopy((i+1)/sections,true),d=canopy(i/sections,true);
    sheet.quadFacing(a,b,c,d,i%3===1?rgb('#dce5e7'):rgb('#e5e9e6'),up);
    rod(d,c,.145,aluminum,detail?12:7);rod(a,b,.103,white);
    rod(a,d,.045,centerRib);
  }
  rod(canopy(1,false),canopy(1,true),.045,centerRib);
  for(const x of [-9.36,9.36]){
    rod([x,platform,9.60],[x*1.027,2.35,9.90],.092,white);
    rod([x,platform,9.60],[x*.92,3.16,5.16],.085,white);
  }
  rod([-8.6,3.15,5.11],[8.6,3.15,5.11],.10,white);
  for(const x of [-6,6])rod([x,3.17,5.17],[x,4.03,1.64],.071,white);
  // Open channel letters can be seen from both front and side. No opaque
  // rectangle behind them; the glazed edge remains visible through each gap.
  const glyph={
    S:[[[.84,.91],[.66,1],[.28,1],[.07,.83],[.12,.64],[.68,.44],[.85,.30],[.81,.13],[.63,.02],[.21,.02],[.04,.11]]],
    K:[[[.10,0],[.10,1]],[[.87,1],[.12,.42]],[[.36,.59],[.90,0]]],
    Y:[[[0,1],[.43,.47],[.85,1]],[[.43,.47],[.43,0]]],
    T:[[[0,.98],[.88,.98]],[[.44,.98],[.44,0]]],
    A:[[[0,0],[.42,1],[.86,0]],[[.20,.44],[.65,.44]]],
    R:[[[.10,0],[.10,1],[.55,1],[.77,.91],[.80,.73],[.70,.60],[.52,.52],[.12,.52]],[[.43,.52],[.86,0]]],
    I:[[[.44,0],[.44,1]],[[.22,1],[.66,1]],[[.22,0],[.66,0]]],
    D:[[[.10,0],[.10,1],[.48,1],[.72,.88],[.84,.64],[.84,.36],[.72,.12],[.48,0],[.10,0]]],
    E:[[[.82,1],[.10,1],[.10,0],[.82,0]],[[.10,.52],[.66,.52]]]
  };
  const red=rgb('#df3936');
  const mark='SKYTIDE', spacing=1.0,width=.68,height=.78;
  rod([-3.5,4.77,12.15],[3.5,4.77,12.15],.038,aluminum);
  for(let i=0;i<mark.length;i++){
    const x=(i-3)*spacing-width/2;
    for(const line of glyph[mark[i]]){
      for(let j=1;j<line.length;j++){
        const at=([a,b])=>[x+a*width,4.79+b*height,12.17];
        letters.rod(at(line[j-1]),at(line[j]),detail?.049:.061,red,detail?7:4);
      }
    }
    if(i%2===0)rod([x+.28,4.39,11.94],[x+.28,4.79,12.17],.023,dark);
  }

  // Equipment tents and white trailer on the outer sides of the visitor deck.
  function tent(x,z,w,d){
    const y=groundLocal(x,z),eave=y+2.36,peak=eave+1.05;
    const rim=[[x-w/2,eave,z-d/2],[x+w/2,eave,z-d/2],[x+w/2,eave,z+d/2],[x-w/2,eave,z+d/2]];
    for(let j=0;j<4;j++){
      const a=rim[j],b=rim[(j+1)%4];
      kit.triFacing(a,b,[x,peak,z],j%2?offWhite:white,up);
      kit.panel(a,b,[b[0],eave-.23,b[2]],[a[0],eave-.23,a[2]],offWhite);
      rod([a[0],y,a[2]],a,.037,aluminum);
      if(j===3||j===0)kit.panel(a,b,[b[0],y+.14,b[2]],[a[0],y+.14,a[2]],white);
    }
  }
  tent(-14.69,5.83,4.78,4.13);tent(-14.69,9.31,4.78,2.83);
  tent(14.74,4.84,3.37,3.26);
  const bx=15.03,bz=4.50,by=groundLocal(bx,bz);
  // Portable glazed attendant booth. The original equipment drawing gives
  // the 2.8 × 1.4 m case; the precise booth position varies by operating day.
  const booth=[[bx-1.31,bz-.70],[bx+1.31,bz-.70],[bx+1.31,bz+.41],[bx+1.09,bz+.69],[bx-1.09,bz+.69],[bx-1.31,bz+.41]];
  kit.prism(booth,by+.07,by+1.02,offWhite);kit.prism(booth,by+1.02,by+1.93,rgb('#53646d'));
  kit.prism(booth,by+1.93,by+2.10,aluminum);kit.prism(booth,by+1.98,by+2.02,navy);
  if(detail)for(const [x,z] of booth)kit.cylinder(x,by+.92,z,.027,1.01,aluminum,5);
  for(const [x,z,w,d] of [[-17.6,-3.04,2.36,5.75],[20.27,-4.31,5.31,2.55]]){
    const y=groundLocal(x,z);
    box(x,z,w,d,y+.16,2.23,offWhite);box(x,z,w+.10,d+.11,y+2.37,.14,aluminum);
    if(detail){box(x-w*.31,z,.08,d*.35,y+.4,1.39,dark);box(x+w*.20,z+d*.502,w*.26,.05,y+.93,.72,rgb('#667980'));}
  }
  for(const fence of serviceFence){
    for(let i=1;i<fence.length;i++){
      const a=fence[i-1],b=fence[i],l=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.ceil(l/2.55);
      for(let j=0;j<n;j++){
        const t=j/n,s=(j+1)/n;
        function fv(t){const x=a[0]+t*(b[0]-a[0]),z=a[1]+t*(b[1]-a[1]);return [x,groundLocal(x,z),z];}
        const u=fv(t),v=fv(s),hi=p=>[p[0],p[1]+1.78,p[2]];
        kit.panel(u,v,hi(v),hi(u),j%3===0?forest:fenceGreen);
        if(detail){rod(hi(u),hi(v),.032,aluminum);kit.cylinder(u[0],u[1],u[2],.037,1.83,aluminum,5);}
      }
    }
  }
  if(detail){
    for(const [x,z] of [[-8.1,12.7],[-5.9,12.7],[-3.8,12.7],[3.8,12.7],[6.2,12.7],[8.6,12.7]]){
      const y=groundLocal(x,z);
      kit.cylinder(x,y,z,.15,.045,dark,10);kit.cylinder(x,y+.04,z,.026,.85,dark,5);
    }
    for(const [a,b] of [[-8.1,-5.9],[-5.9,-3.8],[3.8,6.2],[6.2,8.6]]){
      const z=12.7,p=[a,groundLocal(a,z)+.82,z],q=[b,groundLocal(b,z)+.82,z];
      kit.panel(p,q,[q[0],q[1]-.055,z],[p[0],p[1]-.055,z],dark);
    }
  }
  return {kit,sheet,letters};
}

export function addSkyStarBoarding(scene,ground){
  const group=new T.Group();group.name='SkyTide boarding platform and grounds';
  const base=ground(WHEEL.x,WHEEL.z)+.14;
  group.position.set(WHEEL.x,base,WHEEL.z);group.rotation.y=WHEEL.heading;scene.add(group);
  const grade=(u,v)=>{const [x,z]=boardingWorld(u,v);return ground(x,z)+.24-base;};
  const mats={
    structure:new T.MeshStandardMaterial({vertexColors:true,roughness:.65,metalness:.12}),
    canopy:new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.44,depthWrite:false,metalness:.42,roughness:.23,envMapIntensity:.9}),
    lettering:new T.MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.12,emissive:'#ffe0a0',emissiveIntensity:0})
  };
  function level(near){
    const {kit,sheet,letters}=buildTerminal(near,grade);
    const level=new T.Group();level.name=near?'Boarding platform close':'Boarding platform distant';
    level.add(mesh(kit,mats.structure,'Enclosure, blue skirting, railings and canopy ribs'));
    const roof=mesh(sheet,mats.canopy,'Glazed fan canopy');roof.castShadow=false;
    level.add(roof,mesh(letters,mats.lettering,'SKYTIDE channel letters'));group.add(level);return level;
  }
  const close=level(true),far=level(false);far.visible=false;
  const paved=new Builder();paved.drape(lot,(u,v)=>grade(u,v),.003,[1,1,1],2.5);
  const paving=mesh(paved,lotMaterial(),'Triangle Lot asphalt');paving.castShadow=false;
  const attr=paving.geometry.getAttribute('position'),uv=new Float32Array(attr.count*2);
  for(let i=0;i<attr.count;i++){uv[2*i]=attr.getX(i)/4;uv[2*i+1]=attr.getZ(i)/4;}
  paving.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));group.add(paving);
  const circles=[];
  function barrier(a,b,r=.15){
    const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.42));
    for(let i=0;i<=n;i++){
      const t=i/n,[x,z]=boardingWorld(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]));circles.push({x,z,r});
    }
  }
  const halfStop=stopWidth/2;
  barrier(stopPoint(0,-halfStop),stopPoint(stopLength,-halfStop),.07);
  barrier(stopPoint(0,halfStop),stopPoint(stopLanding,halfStop),.07);
  barrier(stopPoint(stopLength,-halfStop),stopPoint(stopLength,halfStop),.07);
  for(const fence of serviceFence)for(let j=1;j<fence.length;j++)barrier(fence[j-1],fence[j]);
  // Protect front/rear machinery but leave the stair and the two ramp mouths open.
  for(const [a,b] of [
    [[left,front],[stairLeft,front]],[[stairRight,front],[right,front]],
    [[stairLeft,front],[stairLeft,stairEnd]],[[stairRight,front],[stairRight,stairEnd]],
    [[right,front],[right,-2.7]],[[right,-2.7],[left,-2.7]],[[left,-2.7],[left,-.55]],
    [[ramp.left,ramp.lo],[ramp.left,ramp.hi]],[[ramp.right,.58],[ramp.right,ramp.hi]],
    [[-16.8,9.80],[-16.8,3.67]],[[13.72,3.66],[16.34,3.66]],[[13.72,5.23],[16.34,5.23]],
    [[13.72,3.66],[13.72,5.23]],[[16.34,3.66],[16.34,5.23]],
  ])barrier(a,b);
  for(const [u,v] of [[-9.75,-5.25],[9.75,-5.25],[-9.75,5.25],[9.75,5.25]]){
    const [x,z]=boardingWorld(u,v);circles.push({x,z,r:.64});
  }
  for(const [x,z,w,h] of [[-17.6,-3.04,2.36,5.75],[20.27,-4.31,5.31,2.55]]){
    const edges=rectangle(x-w/2,z-h/2,x+w/2,z+h/2);
    for(let i=0;i<4;i++)barrier(edges[i],edges[(i+1)%4]);
  }
  function footHeight(x,z){
    if(Math.abs(x-WHEEL.x)>24||Math.abs(z-WHEEL.z)>26)return null;
    const [u,v]=local(x,z);
    const ut=u-stopA[0],vt=v-stopA[1],t=ut*stopCos+vt*stopSin,n=-ut*stopSin+vt*stopCos;
    if(t>=0 && t<=stopLength && Math.abs(n)<stopWidth/2+.001)return base+stopSurface(t,grade);
    if(u>=ramp.left-.001 && u<=left+.001 && v>=-.551 && v<=ramp.hi+.001){
      const t=Math.min(1,Math.max(0,v)/ramp.hi);return base+platform+(grade(ramp.left,ramp.hi)-platform)*t;
    }
    if(u>=left-.001 && u<=right+.001 && v>=rear-.001 && v<=front+.001)return base+platform;
    if(u>=stairLeft-.001 && u<=stairRight+.001 && v>front && v<=stairEnd+.001){
      const step=Math.min(stairSteps,1+Math.floor((v-front)/(stairEnd-front)*stairSteps));
      return base+platform+(grade(0,stairEnd)-platform)*step/(stairSteps+1);
    }
    return null;
  }
  return {group,footHeight,
    setWeather(weather){mats.lettering.emissiveIntensity=weather==='night'?1.3:(weather==='dusk'||weather==='blue-hour') ? .52 : 0;},
    update(eye){
      const distance=Math.hypot(eye.x-WHEEL.x,eye.z-WHEEL.z,eye.y-base);
      close.visible=distance<(close.visible?165:146);far.visible=!close.visible;
    },
    nearby(p){
      if(Math.abs(p.x-WHEEL.x)>39||Math.abs(p.z-WHEEL.z)>26)return [];
      return circles.filter(b=>Math.abs(p.x-b.x)<7&&Math.abs(p.z-b.z)<7);
    }
  };
}
