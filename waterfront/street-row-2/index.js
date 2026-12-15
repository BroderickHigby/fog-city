// Street repair row 2 (one hook in main.js): the F line Ferry Building boarding platform west of the
// southbound track. Raised platform with granite kerb and yellow tactile strip, end ramps, plaza-side
// railing, the long segmented canopy on round columns with the two "Ferry Terminal" medallions, the
// Muni stop flag and platform benches. Layout and evidence in site.mjs.
//
// The platform joins the streetcars' own boarding-island contact, so tyres and feet climb it.
// ?row2=0 leaves the stop out.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {SITE,canopySegments,roofHeight,columnAs,segmentSpan,platformContact,platformTop,rampFactor} from './site.mjs';

// Brown pavers behind a pale granite band (r03); cream and bronze roof bands with a pale underside (L-7508, r01, r09, r11).
const COLORS={deck:'#8f7867',band:'#c9c5bb',kerb:'#8c887f',side:'#77746c',tactile:'#e2bd2f',rail:'#b3b8b8',
  roof:'#6b4a34',crown:'#d8ccb0',under:'#c9c1ae',fascia:'#8a7a66',column:'#d9d6cc',bench:'#5f6568',pole:'#1d1f20'};
const RGB=Object.fromEntries(Object.entries(COLORS).map(([k,v])=>{const c=new T.Color(v);return [k,[c.r,c.g,c.b]];}));

class Buffer{
  constructor(){this.p=[];this.c=[];}
  tri(a,b,c,col){for(const v of [a,b,c]){this.p.push(v[0],v[1],v[2]);this.c.push(col[0],col[1],col[2]);}}
  quad(a,b,c,d,col){this.tri(a,b,c,col);this.tri(a,c,d,col);}
  /** Quads between consecutive points of two equally sampled lines. */
  strip(l,r,col){for(let i=1;i<l.length;i++)this.quad(l[i-1],r[i-1],r[i],l[i],typeof col==='function'?col(i):col);}
  tube(a,c,r,col,sides=6){
    const ax=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],l=Math.hypot(...ax),u=ax.map(v=>v/l);
    const ref=Math.abs(u[1])<.9?[0,1,0]:[1,0,0];
    const v=[u[1]*ref[2]-u[2]*ref[1],u[2]*ref[0]-u[0]*ref[2],u[0]*ref[1]-u[1]*ref[0]],vl=Math.hypot(...v),vv=v.map(x=>x/vl);
    const w=[u[1]*vv[2]-u[2]*vv[1],u[2]*vv[0]-u[0]*vv[2],u[0]*vv[1]-u[1]*vv[0]];
    const ring=(o,k)=>{const t=2*Math.PI*k/sides;return [0,1,2].map(i=>o[i]+r*(vv[i]*Math.cos(t)+w[i]*Math.sin(t)));};
    for(let k=0;k<sides;k++)this.quad(ring(a,k),ring(a,k+1),ring(c,k+1),ring(c,k),col);
  }
  /** A box in the frame: f along a, r along d, y up, centred at (a, d) on base height y0. */
  box(al,a,d,f,r,y0,y1,col){
    const P=(da,dd,y)=>{const p=al.frameWorld(a+da,d+dd);return [p.x,y,p.z];};
    const c=[[-f,-r],[f,-r],[f,r],[-f,r]];
    for(let i=0;i<4;i++){const [a0,d0]=c[i],[a1,d1]=c[(i+1)%4];this.quad(P(a0,d0,y0),P(a1,d1,y0),P(a1,d1,y1),P(a0,d0,y1),col);}
    this.quad(P(-f,-r,y1),P(f,-r,y1),P(f,r,y1),P(-f,r,y1),col);
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.computeVertexNormals();g.computeBoundingSphere();return g;
  }
}

const range=(a0,a1,step)=>{const n=Math.max(1,Math.ceil((a1-a0)/step));return Array.from({length:n+1},(_,i)=>a0+(a1-a0)*i/n);};

/** Platform, kerb, tactile strip, ramps, railing, columns, benches and the flag pole (one mesh). */
export function buildPlatformGeometry(al,ground){
  const b=new Buffer(),S=SITE,as=range(S.a0-S.ramp,S.a1+S.ramp,.5);
  const at=(a,d,y)=>{const p=al.frameWorld(a,d);return [p.x,y,p.z];};
  const top=(a,d)=>platformTop(al,a,d);
  const slab=(a,d)=>platformTop(al,a,d)-S.height*rampFactor(a)-.01;
  const line=(d,f=top)=>as.map(a=>at(a,d,f(a,d)));
  const edge=S.inner-S.tactile,band=edge-.30;
  const level=i=>rampFactor(as[i-1])>=1&&rampFactor(as[i])>=1;
  b.strip(line(edge),line(S.inner),i=>level(i)?RGB.tactile:RGB.deck);
  b.strip(line(band),line(edge),RGB.band);
  b.strip(line(S.outer),line(band),RGB.deck);
  // Granite kerb face at the track, plaza-side face down to the drawn ground.
  b.strip(line(S.inner),line(S.inner,slab),RGB.kerb);
  b.strip(line(S.outer,(a,d)=>ground(...xz(al,a,d))-.06),line(S.outer),RGB.side);
  // Railing along the plaza side: posts every 2 m, a top rail and a mid rail.
  const rd=S.outer+.1,posts=range(S.a0-S.ramp+.4,S.a1+S.ramp-.4,2);
  for(const a of posts){const y=top(a,rd);b.tube(at(a,rd,y),at(a,rd,y+1.07),.025,RGB.rail,5);}
  for(const h of [1.07,.55]){
    const pts=range(S.a0-S.ramp+.4,S.a1+S.ramp-.4,1).map(a=>at(a,rd,top(a,rd)+h));
    for(let i=1;i<pts.length;i++)b.tube(pts[i-1],pts[i],.022,RGB.rail,5);
  }
  // Canopy columns: round, on the crown line, one on every second roof segment, with a spine beam under the crown.
  const C=S.canopy;
  for(const a of columnAs()){
    const y=top(a,C.column);
    b.tube(at(a,C.column,y),at(a,C.column,y+roofHeight(a,C.column)-C.thick),C.columnRadius,RGB.column,16);
  }
  const spine=range(C.a0+1.2,C.a1-1.2,1).map(a=>at(a,C.column,top(a,C.column)+roofHeight(a,C.column)-C.thick-.1));
  for(let i=1;i<spine.length;i++)b.tube(spine[i-1],spine[i],.11,RGB.under,6);
  // Benches at the back, facing the track: steel seat, back and two legs.
  for(const {a,d} of S.benches){
    const y=top(a,d);
    b.box(al,a,d,.9,.22,y+.42,y+.47,RGB.bench);
    b.box(al,a,d-.2,.9,.03,y+.5,y+.88,RGB.bench);
    for(const f of [-.75,.75])b.box(al,a+f,d,.04,.2,y,y+.42,RGB.bench);
  }
  // Stop flag pole.
  const F=S.flag,fy=top(F.a,F.d);
  b.tube(at(F.a,F.d,fy),at(F.a,F.d,fy+3.25),.045,RGB.pole,8);
  return b;
}
const xz=(al,a,d)=>{const p=al.frameWorld(a,d);return [p.x,p.z];};

/** The canopy roof: a segmented barrel vault, crown on the centre line, half domes at both ends (one mesh). */
export function buildCanopyGeometry(al){
  const b=new Buffer(),C=SITE.canopy,nu=6,nv=8;
  const top=(a,d)=>platformTop(al,a,d);
  for(const seg of canopySegments()){
    const ds=range(C.track,C.back,(C.track-C.back)/nv);
    const grid=(under)=>ds.map(d=>{
      const [a0,a1]=segmentSpan(seg,d);
      return range(a0,a1,(a1-a0)/nu||1).map((a,j,arr)=>{
        const u=arr.length>1?j/(arr.length-1):.5,lift=C.bulge*Math.sin(Math.PI*u),base=top(a,d)+roofHeight(a,d);
        const p=al.frameWorld(a,d);return [p.x,base+(under?lift*.6:lift+C.thick),p.z];
      });
    });
    const upper=grid(false),lower=grid(true);
    for(let i=1;i<ds.length;i++){
      for(let j=1;j<upper[i].length;j++){
        const u=(j-.5)/(upper[i].length-1),col=Math.abs(u-.5)<.25?RGB.crown:RGB.roof;
        b.quad(upper[i-1][j-1],upper[i][j-1],upper[i][j],upper[i-1][j],col);
        b.quad(lower[i-1][j-1],lower[i-1][j],lower[i][j],lower[i][j-1],RGB.under);
      }
    }
    // Fascia round the segment: track and back edges, then the two joints.
    const last=ds.length-1;
    b.strip(upper[0],lower[0],RGB.fascia);b.strip(lower[last],upper[last],RGB.fascia);
    const col=k=>upper.map(r=>r[k<0?r.length-1:k]),colL=k=>lower.map(r=>r[k<0?r.length-1:k]);
    b.strip(col(0),colL(0),RGB.fascia);b.strip(colL(-1),col(-1),RGB.fascia);
  }
  return b;
}

/** A light bar under the spine beam, one quad strip (plain geometry, no vertex colours). */
export function buildLightGeometry(al){
  const C=SITE.canopy,pos=[];
  const pts=range(C.a0+1.6,C.a1-1.6,1);
  const y=a=>platformTop(al,a,C.column)+roofHeight(a,C.column)-C.thick-.23;
  for(let i=1;i<pts.length;i++){
    const q=[[pts[i-1],-.15],[pts[i],-.15],[pts[i],.15],[pts[i-1],.15]].map(([a,o])=>{const p=al.frameWorld(a,C.column+o);return [p.x,y(a),p.z];});
    for(const k of [0,1,2,0,2,3])pos.push(...q[k]);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.computeVertexNormals();return g;
}

/** The warm pool of light on the deck under the canopy at night: kerb + 0.3 m to back edge - 0.3 m, 2 cm up. */
export function buildPoolGeometry(al){
  const S=SITE,C=S.canopy,pos=[],as=range(C.a0+.5,C.a1-.5,1);
  const at=(a,d)=>{const p=al.frameWorld(a,d);return [p.x,platformTop(al,a,d)+.02,p.z];};
  const l=as.map(a=>at(a,S.outer+.3)),r=as.map(a=>at(a,S.inner-.3));
  for(let i=1;i<as.length;i++){const q=[l[i-1],r[i-1],r[i],l[i]];for(const k of [0,1,2,0,2,3])pos.push(...q[k]);}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.computeBoundingSphere();return g;
}

/** Fixed collision circles for cars: columns (r 0.2), benches (r 0.45) and railing posts. */
export function fixedCircles(al){
  const S=SITE,C=S.canopy,out=[];
  const c=(a,d,r)=>{const p=al.frameWorld(a,d);out.push({x:p.x,z:p.z,r,person:false});};
  for(const a of columnAs())c(a,C.column,C.columnRadius);
  for(const {a,d} of S.benches)c(a,d,.45);
  for(const a of range(S.a0-S.ramp+.4,S.a1+S.ramp-.4,2))c(a,S.outer+.1,.08);
  return out;
}

/** The round "Ferry Terminal" medallion and the Muni stop flag, drawn on canvases. */
function signTexture(kind){
  if(typeof document==='undefined')return null;
  const c=document.createElement('canvas');c.width=256;c.height=kind==='flag'?512:256;
  const g=c.getContext('2d');
  if(kind==='medallion'){
    g.fillStyle='#c8a650';g.beginPath();g.arc(128,128,126,0,Math.PI*2);g.fill();
    g.fillStyle='#1f4536';g.beginPath();g.arc(128,128,112,0,Math.PI*2);g.fill();
    g.strokeStyle='#e7dcb8';g.lineWidth=3;g.beginPath();g.arc(128,128,70,0,Math.PI*2);g.stroke();
    g.fillStyle='#e7dcb8';g.font='bold 30px Georgia, serif';g.textAlign='center';g.textBaseline='middle';
    const arc=(text,r,start,dir)=>{const step=.24*dir;let t=start-step*(text.length-1)/2;
      for(const ch of text){g.save();g.translate(128+r*Math.sin(t),128-r*Math.cos(t)*dir);g.rotate(dir>0?t:-t);g.fillText(ch,0,0);g.restore();t+=step;}};
    arc('FERRY',90,0,1);arc('TERMINAL',90,0,-1);
    // A ferry on the water inside the ring.
    g.fillStyle='#e7dcb8';g.fillRect(84,134,88,14);g.fillRect(100,116,56,18);g.fillRect(120,100,16,16);
    g.fillStyle='#7fa7b6';g.fillRect(72,152,112,8);
  }else{
    g.fillStyle='#141414';g.fillRect(0,0,256,512);
    g.fillStyle='#d32f2f';g.beginPath();g.arc(128,96,74,0,Math.PI*2);g.fill();
    g.fillStyle='#ffffff';g.font='bold 46px Helvetica, Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.fillText('MUNI',128,98);
    g.font='bold 38px Helvetica, Arial, sans-serif';g.fillText('streetcar',128,212);
    g.fillStyle='#f2f2f2';g.fillRect(28,262,200,2);
    g.fillStyle='#ffffff';g.beginPath();g.arc(70,330,40,0,Math.PI*2);g.fill();
    g.fillStyle='#141414';g.font='bold 52px Helvetica, Arial, sans-serif';g.fillText('F',70,332);
    g.fillStyle='#ffffff';g.textAlign='left';g.font='bold 24px Helvetica, Arial, sans-serif';
    g.fillText('Market &',122,316);g.fillText('Wharves',122,346);
    g.font='22px Helvetica, Arial, sans-serif';g.fillText('Ferry Building',30,440);
  }
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('sign',4);return t;
}

export function addStreetRow2(scene,{streetcars,ground,low=false,params=null}={}){
  const search=params ?? (typeof location!=='undefined'?new URLSearchParams(location.search):new URLSearchParams());
  if(!streetcars?.alignment||search.get('row2')==='0')return null;
  const al=streetcars.alignment;
  const group=new T.Group();group.name='street-row-2-ferry-platform';
  const solid=new T.MeshStandardMaterial({vertexColors:true,roughness:.78,metalness:.12,side:T.DoubleSide});
  const roofMaterial=new T.MeshStandardMaterial({vertexColors:true,roughness:.6,metalness:.15,side:T.DoubleSide});
  // A warm light bar under the spine, as on the real canopy at night; dim by day.
  const lightMaterial=new T.MeshStandardMaterial({color:'#fff4dc',emissive:'#ffe2b0',emissiveIntensity:.4,roughness:.4});
  const platform=new T.Mesh(buildPlatformGeometry(al,ground).geometry(),solid);
  platform.name='row2-platform';platform.receiveShadow=!low;platform.castShadow=!low;
  const canopy=new T.Mesh(buildCanopyGeometry(al).geometry(),roofMaterial);
  canopy.name='row2-canopy';canopy.castShadow=!low;canopy.receiveShadow=!low;
  const lights=new T.Mesh(buildLightGeometry(al),lightMaterial);lights.name='row2-canopy-lights';
  // The light falling on the deck at night (hidden by day).
  const poolMaterial=new T.MeshBasicMaterial({color:'#ffd9a0',transparent:true,opacity:.18,blending:T.AdditiveBlending,depthWrite:false});
  const pool=new T.Mesh(buildPoolGeometry(al),poolMaterial);pool.name='row2-light-pool';pool.visible=false;
  group.add(platform,canopy,lights,pool);
  // Medallions on two columns, both faces, and the stop flag panel facing the track.
  const signs=[];
  const medTex=signTexture('medallion'),flagTex=signTexture('flag');
  const medMat=new T.MeshStandardMaterial({map:medTex,color:medTex?0xffffff:0x1f4536,roughness:.5,metalness:.3,side:T.DoubleSide});
  const flagMat=new T.MeshStandardMaterial({map:flagTex,color:flagTex?0xffffff:0x141414,roughness:.6,side:T.DoubleSide});
  const C=SITE.canopy,segs=canopySegments();
  const face=(a,d,y,w,h,mat,geo,flip=false)=>{
    const p=al.frameWorld(a,d),m=new T.Mesh(geo,mat);
    m.position.set(p.x,y,p.z);
    // Plane normal +z turned to point across the platform, toward the track (+d), or away from it.
    m.rotation.y=Math.atan2(-p.tz,p.tx)+(flip?Math.PI:0);
    m.scale.set(w,h,1);group.add(m);signs.push(m);return m;
  };
  const disc=new T.CircleGeometry(.5,32),plane=new T.PlaneGeometry(1,1);
  for(const k of SITE.medallions){
    const s=segs[Math.min(k,segs.length-1)],a=(s.a0+s.a1)/2;
    const y=platformTop(al,a,C.column)+2.55;
    face(a,C.column+C.columnRadius+.03,y,.86,.86,medMat,disc);
    face(a,C.column-C.columnRadius-.03,y,.86,.86,medMat,disc,true);
  }
  const F=SITE.flag;
  face(F.a+.07,F.d,platformTop(al,F.a,F.d)+2.62,.42,.84,flagMat,plane);
  scene.add(group);
  // Tyres and feet: the streetcar island contact now covers this platform too.
  const islands=streetcars.contact;
  streetcars.contact=(x,z)=>islands(x,z)||platformContact(al,x,z);
  // Cars: columns, benches and railing posts are solid, like the overhead poles beside them.
  const fixed=fixedCircles(al),near=streetcars.nearby;
  if(near)streetcars.nearby=car=>{const c=near(car);for(const f of fixed)if(Math.abs(car.x-f.x)<30&&Math.abs(car.z-f.z)<30)c.push(f);return c;};
  // Night: the light bar glows and a warm pool falls on the deck.
  const sw=streetcars.setWeather;
  if(sw)streetcars.setWeather=id=>{sw(id);const night=id!=='clear';lightMaterial.emissiveIntensity=night?4:.4;pool.visible=night;};
  return {
    group,
    contact:(x,z)=>platformContact(al,x,z),
    info:()=>({stop:'s7283',platform:[SITE.a0,SITE.a1],segments:segs.length,columns:columnAs(segs).length,fixed:fixed.length,night:pool.visible,
      triangles:(platform.geometry.attributes.position.count+canopy.geometry.attributes.position.count)/3,draws:4+signs.length}),
    dispose(){
      streetcars.contact=islands;
      if(near)streetcars.nearby=near;
      if(sw)streetcars.setWeather=sw;
      scene.remove(group);
      for(const m of [platform,canopy,pool])m.geometry.dispose();
      lights.geometry.dispose();lightMaterial.dispose();poolMaterial.dispose();disc.dispose();plane.dispose();solid.dispose();roofMaterial.dispose();medMat.dispose();flagMat.dispose();medTex?.dispose();flagTex?.dispose();
    },
  };
}
