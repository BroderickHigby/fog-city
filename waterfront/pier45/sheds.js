// Built-up monitor roofs follow the 2025 San Francisco 8 cm ortho. Street fronts:
// https://www.mapillary.com/app/?pKey=399678638258600 (WavyPanels, 2021)
// https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationSec7.pdf pp. 89–90.
import * as T from 'three';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {housesIn} from '../../src/sim/pack.ts';
import {Builder,rgb,ringArea,triangulate} from '../marina-landmarks/geometry.js';
import {SHED_SOURCES,sourceIds,outlines,deck,museumSill,doorHead,recessWidth,recessDepth,frontFrame,dPoint,dCoordinates,dLookout} from './sheds-site.mjs';
import atlas from './sheds-atlas.json' with {type:'json'};
import {runSteps} from '../air-perf/steps.mjs';

const materialURL=new URL('./sheds-materials.webp',import.meta.url).href;
const palette=Object.fromEntries(Object.entries({
  white:'#ffffff',stucco:'#b8b3a6',stone:'#c8c3b6',lintel:'#c2bcae',mould:'#a09b90',foot:'#969488',
  service:'#a7a79a',score:'#959689',cap:'#85867b',metal:'#6a6f6a',glass:'#4b5656',beam:'#4a4c46',
  dark:'#3b3e38',inside:'#42423a',deep:'#30322f',floor:'#77756a',shutter:'#718177',concrete:'#b2afa2',
  red:'#8a4b49',blue:'#405268',flag:'#cac7b8',lookout:'#948e83',cornice:'#79786f'
}).map(([name,hex])=>[name,rgb(hex)]));
const up=[0,1,0],plain=[2020/2048,1-1128/2048],mix=(a,b,t)=>a+(b-a)*t;
const xz=([x,,z])=>[x,z];
const ratio=(a,b,t)=>[(1-t)*a[0]+t*b[0],(1-t)*a[1]+t*b[1]];
const solid=(kit,l,r,k,d,b,t,p,color)=>kit.prism([xz(p(l,b,k)),xz(p(r,b,k)),xz(p(r,b,d)),xz(p(l,b,d))],b,t,color,{top:color});
class ShedBuilder extends Builder{
  constructor(){super();this.uv=[];}
  tri(a,b,c,col){super.tri(a,b,c,col);this.uv.push(...plain,...plain,...plain);}
  mapped(points,name,dir,coords=[[0,1],[1,1],[1,0],[0,0]],tint=palette.white){
    const before=this.p.length/3,[l,t,w,h]=atlas[name];
    this.quadFacing(...points,tint,dir);
    for(let n=before;n<this.p.length/3;n++){
      const o=n*3,j=points.findIndex(p=>p[0]===this.p[o]&&p[1]===this.p[o+1]&&p[2]===this.p[o+2]);
      const [u,v]=coords[j];this.uv[n*2]=(l+1+u*(w-2))/2048;this.uv[n*2+1]=1-(t+1+v*(h-2))/2048;
    }
  }
  mesh(material){
    const g=this.geometry();
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    const m=new T.Mesh(g,material);m.receiveShadow=true;return m;
  }
}
function plaque(kit,p,a,b,low,high,offset,key,dir){
  kit.mapped([p(a,low,offset),p(b,low,offset),p(b,high,offset),p(a,high,offset)],key,dir);
}
function panel(kit,p,l,r,lo,hi,d,col,normal){
  kit.quadFacing(p(l,lo,d),p(r,lo,d),p(r,hi,d),p(l,hi,d),col,normal);
}
function pointedRoof(x) {
  const a=Math.abs(x);
  // The threshold is a broad, shallow Gothic opening. Only the shoulders
  // curve. The mouldings meet at a low peak over the steel door head.
  if(a<6.37)return 11.98-a*.225;
  const t=Math.min(1,(a-6.37)/(.92));return 10.55-1.14*(1-Math.sqrt(1-t*t));
}
function entryMarkings(kit,p,world){
  // Ray checks put this flush pedestrian apron on the DEM. The vehicle strip
  // starts just beyond it. Stay within the 3.7 m throat and follow each facet.
  const color=rgb('#ded9c4'),warning=rgb('#d5aa49');
  const project=poly=>poly.map(([x,v])=>xz(p(x,0,-v)));
  const draw=(poly,c)=>kit.drape(project(poly),(x,z)=>meshGroundHeight(world,x,z),.022,c,.65);
  const l=-7.35,r=-.12,front=.22,back=3.68,w=.115;
  draw([[l,front],[r,front],[r,front+w],[l,front+w]],color);
  draw([[l,back-w],[r,back-w],[r,back],[l,back]],color);
  for(const x of [l,r-w])draw([[x,front],[x+w,front],[x+w,back],[x,back]],color);
  for(let x=l-5;x<r;x+=1.61){
    const poly=[[x,front],[x+.16,front],[x+3.81,back],[x+3.65,back]];
    const part=clipHalf(clipHalf(poly,0,l,true),0,r,false);if(part.length>=3)draw(part,color);
  }
  const shape=[[.16,.08],[7.03,.08],[7.03,.76],[5.80,1.06],[.23,1.12]];
  draw(shape,warning);
  for(let x=.37;x<6.97;x+=.28)draw([[x,.18],[x+.032,.18],[x+.032,.73],[x,.73]],rgb('#be963f'));
}
function streetPortal(kit,ring,name,near,world){
  const {width,point:p}=frontFrame(ring),edge=width*.5,dir=[ring[0][1]-ring[1][1],0,ring[1][0]-ring[0][0]];
  const face=(l,r,b,t,d,c)=>panel(kit,p,l,r,b,t,d,c,dir);
  const label=(l,r,b,t,d,key)=>plaque(kit,p,l,r,b,t,d,key,dir);
  const box=(l,r,b,t,front,back,c)=>{
    if(near)solid(kit,l,r,front,back,b,t,p,c);
    else face(l,r,b,t,front,c);
  };
  const opening=7.29,museum=name==='A',portalEdge=12.04,flankTop=12.18;
  const column=(x,width,b,t,depth)=>{
    box(x-width*.5,x+width*.5,b,t,-depth,.38,palette.stucco);
    if(!near)return;
    box(x-width*.48,x+width*.48,t-.12,t+.065,-depth-.075,.35,palette.stone);
    if(width>.46){
      const l=x-width*.30,r=x+width*.30;
      face(l,r,t-1.06,t-.22,-depth-.012,palette.mould);
      face(l+.057,r-.057,t-1.00,t-.26,-depth-.02,palette.lintel);
      const i=(l+r)/2;
      kit.triFacing(p(l+.055,t-.42,-depth-.033),p(r-.055,t-.42,-depth-.033),p(i,t-.25,-depth-.033),palette.stone,dir);
    }
  };
  for(const sign of [-1,1]){
    const outer=sign*edge,inner=sign*portalEdge;
    const val=(i)=>mix(inner,outer,i/3);
    for(let j=0;j<3;j++){
      const l=Math.min(val(j),val(j+1)),r=Math.max(val(j),val(j+1));
      // Recessed industrial sash in two ranks, separated with raised panels.
      face(l,r,deck-.29,3.00,.14,palette.foot);
      label(l+.32,r-.32,3.00,6.20,.18,'window'+((j+(sign>0?1:0))%4));
      face(l,r,6.20,7.21,.14,palette.stucco);
      label(l+.32,r-.32,7.21,10.14,.18,'window'+((j+2)%4));
      face(l,r,10.14,flankTop,.14,palette.stucco);
      for(const y of [3,6.24,7.22,10.17,flankTop-.19])box(l,r,y-.067,y+.08,-.14,.26,palette.lintel);
      if(near){
        for(let f=0;f<3;f++){
          const x=mix(l+.42,r-.42,f/3),e=mix(l+.42,r-.42,(f+1)/3);
          for(const [lo,hi] of [[6.35,7.06],[10.49,11.76]]){
            face(x+.044,e-.044,lo,hi,.122,palette.mould);
            face(x+.11,e-.11,lo+.068,hi-.095,.110,palette.stucco);
          }
        }
      }
      column(val(j+1),.65,deck-.25,flankTop+.20,.19);
    }
    // Two full-height buttresses frame a narrow ancillary doorway to each side.
    const l=Math.min(sign*opening,inner),r=Math.max(sign*opening,inner);
    face(l,r,deck-.2,12.98,.16,palette.stucco);
    face((l+r)/2-.48,(l+r)/2+.48,deck,4.42,.13,palette.mould);
    if(near){
      face((l+r)/2-.39,(l+r)/2+.39,deck+.10,4.34,.105,palette.metal);
      face((l+r)/2-.33,(l+r)/2+.33,3.26,4.2,.09,palette.glass);
      face((l+r)/2-.40,(l+r)/2+.40,7.7,10.54,.10,palette.mould);
      if(name==='A'){
        const m=(l+r)/2,k=palette.blue;
        kit.panel(p(m-.76,4.36,-.85),p(m+.76,4.36,-.85),p(m+.76,4.82,.13),p(m-.76,4.82,.13),k);
      }
    }
    column(sign*(opening+.34),.71,deck-.25,13.09,.44);column(sign*(portalEdge-.40),.79,deck-.25,12.93,.39);
  }
  const breaks=[-opening,-7.245,-7.12,-6.92,-6.67,-6.37,-4.1,-2.05,0,2.05,4.1,6.37,6.67,6.92,7.12,7.245,opening];
  for(let i=1;i<breaks.length;i++){
    const l=breaks[i-1],r=breaks[i],y0=pointedRoof(l),y1=pointedRoof(r),t0=14.42-Math.abs(l)*.196,t1=14.42-Math.abs(r)*.196;
    const patch=(bot0,bot1,top0,top1,d,col)=>kit.quadFacing(p(l,bot0,d),p(r,bot1,d),p(r,top1,d),p(l,top0,d),col,dir);
    const rim=(a,b,d,e,col)=>kit.quadFacing(p(l,a,d),p(r,b,d),p(r,b,e),p(l,a,e),col,[0,1,0]);
    patch(8.44,8.44,y0,y1,.26,museum?palette.dark:palette.glass);
    patch(y0,y1,y0+.18,y1+.18,-.24,palette.stone);
    patch(y0+.18,y1+.18,y0+.32,y1+.32,-.12,palette.lintel);
    patch(y0+.32,y1+.32,t0-.16,t1-.16,0,palette.stucco);
    patch(t0-.16,t1-.16,t0,t1,-.13,palette.stone);
    rim(t0,t1,-.13,.48,palette.mould);
    for(const [a,b,back,front] of [[t0-.16,t1-.16,0,-.13],[y0+.32,y1+.32,0,-.12],[y0+.18,y1+.18,-.12,-.24]]){
      kit.quadFacing(p(l,a,back),p(r,b,back),p(r,b,front),p(l,a,front),palette.mould,[0,-1,0]);
    }
    kit.quadFacing(p(l,y0,-.24),p(r,y1,-.24),p(r,y1,.27),p(l,y0,.27),palette.mould,[0,-1,0]);
    if(!museum&&near){
      const y=pointedRoof(l+.02);if(y>8.6)face(l,l+.052,8.46,y,.245,palette.mould);
      for(let v=9;v<y1-.25;v+=.53)face(l,r,v,v+.04,.245,palette.mould);
    }
  }
  box(-opening,opening,doorHead,8.53,-.10,.41,palette.beam);
  label(-opening+.06,opening-.06,doorHead+.045,8.48,-.114,'header'+name);
  if(museum){
    if(near)entryMarkings(kit,p,world);
    label(-6.05,6.09,8.83,9.86,.235,'banner');
    label(.10,opening-.09,museumSill,doorHead,.075,'museum');
    face(.10,opening-.09,deck-.18,museumSill,.072,palette.foot);
    // Dark vehicle alcove on the left of the museum's signed public entrance.
    const lo=museumSill,l=-recessWidth,r=-.09,b=recessDepth,inSill=2.14;
    face(l,r,inSill,doorHead,b,palette.deep);
    kit.quadFacing(p(l,lo,0),p(l,inSill,b),p(l,doorHead,b),p(l,doorHead,0),palette.inside,[1,0,0]);
    kit.quadFacing(p(r,inSill,b),p(r,lo,0),p(r,doorHead,0),p(r,doorHead,b),palette.inside,[-1,0,0]);
    kit.quadFacing(p(l,doorHead,0),p(r,doorHead,0),p(r,doorHead,b),p(l,doorHead,b),palette.dark,[0,-1,0]);
    kit.quadFacing(p(l,lo,0),p(r,lo,0),p(r,inSill,b),p(l,inSill,b),palette.floor,up);
    box(-opening,l,deck-.09,doorHead,-.02,.25,palette.mould);
    box(opening-.10,opening,deck-.09,doorHead,-.02,.25,palette.beam);
    box(-.11,.10,deck-.05,doorHead,.01,.33,palette.beam);
  } else {
    label(-opening+.06,-.11,deck,doorHead,.12,'door1');
    label(.11,opening-.06,deck,doorHead,.12,'door1');
    box(-.12,.12,deck-.05,doorHead,.01,.28,palette.metal);
  }
  const flag=p(0,14.42,.24);kit.cylinder(flag[0],14.40,flag[2],.052,5.36,palette.metal,6);
  if(near){const c=palette.flag;kit.panel([flag[0],19.59,flag[2]],[flag[0]+.92,19.49,flag[2]-.20],[flag[0]+1.71,18.78,flag[2]+.03],[flag[0],18.98,flag[2]],c);}
}
function wallEdge(kit,a,b,ring,eave,near,name,end=false){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),sign=Math.sign(ringArea(ring));
  const nx=sign*dz/length,nz=-sign*dx/length,n=[nx,0,nz];
  const p=(x,y,inset=0)=>[a[0]+dx*x/length+nx*inset,y,a[1]+dz*x/length+nz*inset];
  const count=Math.max(1,Math.round(length/(end?8.5:10.8)));
  for(let j=0;j<count;j++){
    const l=j*length/count,r=(j+1)*length/count,idx=name==='A'&&j%4!==1?2:(j%3===1?1:0);
    if(length<5){panel(kit,p,l,r,deck-.30,eave,0,palette.service,n);continue;}
    plaque(kit,p,l,r,deck-.30,eave,0,'side'+idx,n);
    if(near&&length>9){
      const m=(l+r)/2,w=(r-l)*.243;
      kit.beam(...p(m-w,deck+.70,.10),...p(m+w,deck+.70,.10),.30,.10,palette.foot);
    }
  }
  if(near)kit.beam(...p(0,eave-.09,.07),...p(length,eave-.09,.07),.15,.16,palette.cap);
}
function uvRoof(ring){
  const projected=ring.map(([x,z])=>dCoordinates(x,z)),ss=projected.map(p=>p[0]),vs=projected.map(p=>p[1]);
  const left=Math.min(...ss)-8,top=Math.min(...vs)-6;
  const width=Math.max(...ss)+8-left,height=Math.max(...vs)+6-top;
  return ([x,,z])=>{const [s,v]=dCoordinates(x,z);return [(s-left)/width,(v-top)/height];};
}
function monitorShed(kit,name,near,world){
  const ring=outlines[name],[a,b,c,d]=ring,uv=uvRoof(ring);
  const p=(u,y,s)=>{const [x,z]=ratio(ratio(a,b,u),ratio(d,c,u),s);return [x,y,z];};
  const eave=10.62,lower=11.82,cap=13.05,ridge=name==='A'?14.13:13.82;
  wallEdge(kit,b,c,ring,eave,near,name);wallEdge(kit,c,d,ring,eave,near,name,true);wallEdge(kit,d,a,ring,eave,near,name);
  const bands=[[0,eave],[.347,lower],[.347,cap],[.501,ridge],[.65,cap],[.65,lower],[1,eave]];
  for(let j=1;j<bands.length;j++){
    const [l,small]=bands[j-1],[r,big]=bands[j],monitor=l===r;
    const nearHead=y=>y-(y>lower?.44:0);
    const vertex=(u,y,t)=>p(u,t===0?nearHead(y):y,t);
    if(monitor){
      const inner=ratio(a,b,.5),outer=ratio(a,b,l),n=[outer[0]-inner[0],0,outer[1]-inner[1]];
      const count=near?Math.max(12,Math.round(Math.hypot(c[0]-b[0],c[1]-b[1])/4.1)):24;
      for(let i=0;i<count;i++){
        const s=i/count,t=(i+1)/count,lo=Math.min(small,big),hi=Math.max(small,big);
        const q=[vertex(l,lo,s),vertex(l,lo,t),vertex(l,hi,t),vertex(l,hi,s)];
        kit.mapped(q,'window'+(i%4),n);
      }
    }else for(const [s,t] of [[0,.06],[.06,1]]){
      const points=[vertex(l,small,s),vertex(r,big,s),vertex(r,big,t),vertex(l,small,t)];
      kit.mapped(points,'roof'+name,up,points.map(uv));
    }
    if(!monitor){
      const out=[c[0]-b[0],0,c[1]-b[1]];
      kit.quadFacing(p(l,eave,1),p(r,eave,1),p(r,big,1),p(l,small,1),palette.service,out);
    }
  }
  // A/B both show four evenly spaced cowls along the raised centre ridge.
  if(near)for(const t of [.235,.439,.64,.84]){
    const [x,,z]=p(.50,ridge,t);
    kit.cylinder(x,ridge-.06,z,.28,.54,palette.cap,10);
    kit.cylinder(x,ridge+.44,z,.42,.14,palette.lintel,12);
  }
  if(near&&name==='B')for(const t of [.17,.46]){
    const [x,,z]=p(.76,0,t);
    kit.box(x,11.5,z,3.35,2.1,.68,-2.27,palette.cap,{top:palette.lintel});
  }
  streetPortal(kit,ring,name,near,world);
}
function clipHalf(points,axis,value,above){
  const result=[];
  for(let i=0;i<points.length;i++){
    const a=points[(i+points.length-1)%points.length],b=points[i],d0=a[axis]-value,d1=b[axis]-value;
    const ia=above?d0>=0:d0<=0,ib=above?d1>=0:d1<=0;
    if(ia!==ib)result.push(ratio(a,b,d0/(d0-d1)));
    if(ib)result.push(b);
  }
  return result;
}
// The bay photograph resolves one tall central sash opening, a lower arched
// window to each side and two blue personnel doors. The building at left in
// that 2014 view was C, which no longer stands.
function bayEnd(kit,ring,near){
  const a=ring[1],b=ring[2],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const ux=(b[0]-a[0])/length,uz=(b[1]-a[1])/length,n=[uz,0,-ux];
  // At the outshore edge the outside points north-west.
  if(n[0]*-.768+n[2]*-.641<0){n[0]*=-1;n[2]*=-1;}
  const p=(x,y,d=0)=>[(a[0]+b[0])/2+ux*x+n[0]*d,y,(a[1]+b[1])/2+uz*x+n[2]*d];
  const face=(l,r,b,t,d,c)=>panel(kit,p,l,r,b,t,d,c,n);
  const half=length/2;
  face(-half,half,deck-.23,10.98,0,palette.concrete);
  for(const [mid,w,lo,hi] of [[-8.86,3.28,5.10,7.79],[0,5.94,2.97,8.60],[8.86,3.28,5.10,7.79]]){
    const l=mid-w/2,r=mid+w/2;
    plaque(kit,p,l,r,lo,hi,.031,'window1',n);
    for(let i=0;i<8;i++){
      const y=t=>hi+.23*(1-(2*t-1)**2),k=i/8,v=(i+1)/8;
      kit.quadFacing(p(l+k*w,hi,.031),p(l+v*w,hi,.031),p(l+v*w,y(v),.031),p(l+k*w,y(k),.031),palette.glass,n);
    }
  }
  for(const x of [-5.24,5.24]){
    face(x-.53,x+.53,deck,3.30,.032,palette.mould);face(x-.43,x+.43,deck,3.23,.048,palette.blue);
    if(near)face(x-.42,x+.42,6.98,8.64,.030,palette.mould);
  }
  for(const x of [-6.05,-3.4,3.4,6.05])solid(kit,x-.12,x+.12,.08,-.14,deck,11.25,p,palette.stucco);
  for(const [l,r,y1,y2] of [[-half,-3.3,10.96,10.96],[-3.3,0,10.96,11.91],[0,3.3,11.91,10.96],[3.3,half,10.96,10.96]]){
    kit.quadFacing(p(l,10.90,.02),p(r,10.90,.02),p(r,y2,.02),p(l,y1,.02),palette.stucco,n);
    kit.beam(...p(l,y1,.02),...p(r,y2,.02),.21,.17,palette.cap);
  }
}
function shedD(kit,near){
  const ring=outlines.D,coords=ring.map(([x,z])=>dCoordinates(x,z)),uv=uvRoof(ring),eave=10.45;
  for(let i=0;i<ring.length;i++)if(i!==1)wallEdge(kit,ring[i],ring[(i+1)%ring.length],ring,eave,near,'D',i===5||i===6);
  bayEnd(kit,ring,near);
  // The long, east apron cuts diagonally into D. Only the landward ~80 metres
  // retain a full raised monitor. Its old 2010 tower was centred above the shed.
  const cut=87.8;
  const inshore=clipHalf(coords,0,cut,false),outshore=clipHalf(coords,0,cut,true);
  const surfaces=(ring,section)=>{
    for(const [l,r,height] of section){
      const polygon=clipHalf(clipHalf(ring,1,l,true),1,r,false);
      if(polygon.length<3)continue;
      for(const tri of triangulate(polygon)){
        const pts=tri.map(([s,v])=>dPoint(s,height(v),v));
        // A triangle is stored as one face, with the same projected UV as A/B.
        const start=kit.uv.length;
        kit.triFacing(...pts,palette.white,up);
        const [x,y,w,h]=atlas.roofD;
        for(let j=0;j<3;j++){
          const i=kit.p.length-9+j*3,[u,v]=uv(kit.p.slice(i,i+3));
          kit.uv[start+j*2]=(x+1+u*(w-2))/2048;kit.uv[start+j*2+1]=1-(y+1+v*(h-2))/2048;
        }
      }
    }
  };
  const l=23.4,r=34.7,mid=(l+r)/2;
  surfaces(inshore,[[-10,l,v=>eave+.065*Math.max(0,v-9.8)],[l,mid,v=>12.52+.11*(v-l)],
    [mid,r,v=>12.52+.11*(r-v)],[r,60,v=>eave+.065*Math.max(0,47.1-v)]]);
  const outerRoof=v=>12.13-.085*Math.abs(v-21.7);
  surfaces(outshore,[[-10,21.7,outerRoof],[21.7,60,outerRoof]]);
  // Fascias close each irregular roof verge down to its measured wall. Include
  // intermediate breaks so a low-pitched roof cannot leave a triangular gap.
  const inRoof=v=>v<l?eave+.065*Math.max(0,v-9.8):v>r?eave+.065*Math.max(0,47.1-v):12.52+.11*(v<mid?v-l:r-v);
  const sign=Math.sign(ringArea(ring));
  for(let i=0;i<ring.length;i++){
    const a=coords[i],b=coords[(i+1)%coords.length],pieces=[0,1];
    for(const [axis,k] of [[0,cut],[1,l],[1,r],[1,mid],[1,21.7]]){
      const f=(k-a[axis])/(b[axis]-a[axis]);if(f>0&&f<1)pieces.push(f);
    }
    pieces.sort((a,b)=>a-b);
    const wa=ring[i],wb=ring[(i+1)%ring.length],n=[sign*(wb[1]-wa[1]),0,-sign*(wb[0]-wa[0])];
    for(let j=1;j<pieces.length;j++){
      const [s1,v1]=ratio(a,b,pieces[j-1]),[s2,v2]=ratio(a,b,pieces[j]),h=(s1+s2)/2<cut?inRoof:outerRoof;
      const y1=h(v1+Math.sign(v2-v1)*.0001),y2=h(v2+Math.sign(v1-v2)*.0001);
      kit.quadFacing(dPoint(s1,eave,v1),dPoint(s2,eave,v2),dPoint(s2,y2,v2),dPoint(s1,y1,v1),palette.service,n);
    }
  }
  for(const side of [l,r]){
    for(let s=8.8;s<cut;s+=3.9){
      const t=Math.min(cut,s+3.9),n=side===l?[-.641,0,.768]:[.641,0,-.768];
      kit.mapped([dPoint(s,11.22,side),dPoint(t,11.22,side),dPoint(t,12.53,side),dPoint(s,12.53,side)],'window0',n);
    }
  }
  for(const s of [8.79,cut]){
    const n=s===cut?[-.768,0,-.641]:[.768,0,.641];
    const ll=dPoint(s,11.13,l),rr=dPoint(s,11.13,r);
    kit.quadFacing(ll,rr,dPoint(s,12.53,r),dPoint(s,12.53,l),palette.service,n);
    kit.triFacing(dPoint(s,12.53,l),dPoint(s,12.53,r),dPoint(s,13.15,mid),palette.service,n);
  }
  const station=dLookout.map(([s,v])=>xz(dPoint(s,0,v)));
  kit.prism(station,10.64,15.16,palette.lookout,{top:palette.cap});
  if(near){
    const sgn=Math.sign(ringArea(station));
    for(let i=0;i<station.length;i++){
      const a=station[i],b=station[(i+1)%station.length],n=[sgn*(b[1]-a[1]),0,-sgn*(b[0]-a[0])],length=Math.hypot(n[0],n[2]);
      const p=(t,y)=>{const [x,z]=ratio(a,b,t);return [x+.02*n[0]/length,y,z+.02*n[2]/length];};
      if(length<3)continue;
      kit.mapped([p(.085,12.59),p(.915,12.59),p(.915,14.57),p(.085,14.57)],'window1',n);
    }
    for(const s of [26,66,108,163]){
      const [x,,z]=dPoint(s,0,mid),top=s<cut?13.15:outerRoof(mid);
      kit.cylinder(x,top-.06,z,.27,.55,palette.cap,8);kit.cylinder(x,top+.49,z,.4,.12,palette.lintel,10);
    }
  }
}

export const addPier45Sheds=(...given)=>runSteps(pier45ShedsSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* pier45ShedsSteps(scene,world){
  const sources=world.tiles.flatMap(tile=>tile.pier45ShedSources??housesIn(tile,SHED_SOURCES));
  const loaded=new Set(sources.map(b=>b.id)),group=new T.Group();
  group.name='Pier 45 transit sheds A, B and D';
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.93});
  if(sources.length && typeof document!=='undefined' && document.createElementNS){
    const texture=new T.TextureLoader().load(materialURL,tex=>{
      tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;mat.map=tex;mat.needsUpdate=true;
    });
    mat.addEventListener('dispose',()=>texture.dispose());
  }
  const levels=[];
  for(const near of [true,false]){
    const kit=new ShedBuilder();
    for(const name of ['A','B'])if(loaded.has(sourceIds[name])){monitorShed(kit,name,near,world);yield;}
    if(loaded.has(sourceIds.D))shedD(kit,near);
    yield;
    const mesh=kit.mesh(mat);mesh.visible=near;mesh.castShadow=near;
    mesh.name=near?'Portals, industrial sash and museum entrance':'Pier 45 distant roof monitors and portals';group.add(mesh);levels.push(mesh);
    yield;
  }
  scene.add(group);
  const centers=[[-1974,-1536],[-2138,-1600],[-2288,-1702],[-2353,-1754]];
  function update(eye){
    const range=levels[0].visible?490:430;
    const near=centers.some(([x,z])=>(eye.x-x)**2+(eye.z-z)**2+(eye.y-8)**2<range*range);
    levels[0].visible=near;levels[1].visible=!near;
  }
  return {group,replacedBuildings:sources,update};
}
