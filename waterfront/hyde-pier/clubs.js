import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb,createMaterials} from '../marina-landmarks/geometry.js';
import {clubParts,clubSourceIds,clubOrigin,clubAngle,clubLocal,clubYards,clubLaunches,cupolas,polygon8} from './clubs-site.mjs';

import {sandStations,sandBands,sandEnd,sandPoint} from './clubs-shore.mjs';

function sandMesh(){
  const builder=new Builder(),color=rgb(0xcdb88e);
  for(let i=1;i<sandBands.length;i++){
    const a=sandBands[i-1],b=sandBands[i],lastA=sandEnd(a),lastB=sandEnd(b);
    const cuts=[...new Set([sandStations[0][0],...sandStations.map(p=>p[0]).filter(x=>x<Math.max(lastA,lastB)),Math.max(lastA,lastB)])];
    const local=(x,t)=>{const [wx,y,z]=sandPoint(x,t),[u,v]=clubLocal(wx,z);return [u,y,-v];};
    for(let j=1;j<cuts.length;j++){
      const n=Math.ceil((cuts[j]-cuts[j-1])/2);
      for(let k=0;k<n;k++){
        const x=cuts[j-1]+(cuts[j]-cuts[j-1])*k/n,xx=cuts[j-1]+(cuts[j]-cuts[j-1])*(k+1)/n;
        builder.quadFacing(local(Math.min(x,lastA),a),local(Math.min(xx,lastA),a),local(Math.min(xx,lastB),b),local(Math.min(x,lastB),b),color,[0,1,0]);
      }
    }
  }
  const mesh=new T.Mesh(builder.geometry(),createMaterials().sand);
  mesh.name='Club beach between Jefferson and Hyde';mesh.receiveShadow=true;
  return mesh;
}
const wall=rgb('#fffcf0'), blue=rgb('#3b6073'), red=rgb('#743e38'), iron=rgb('#444a47'), white=rgb('#edece1');
const asphalt=rgb('#a2a19a'), tar=rgb('#737570'), slate=rgb('#657071'), brown=rgb('#8d7160'), wood=rgb('#b9a895');
const point=(u,y,v)=>[u,y,-v];
const toRing=ring=>ring.map(([u,v])=>[u,-v]);
class TexturedBuilder extends Builder {
  constructor(scale,roof=false){super();this.tex=[];this.scale=scale;this.roof=roof;}
  tri(a,b,c,col){
    super.tri(a,b,c,col);
    const nx=(b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]);
    const nz=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    for(const [x,y,z] of [a,b,c])this.tex.push((this.roof||Math.abs(nz)>Math.abs(nx)?x:z)/this.scale,(this.roof?z:y)/this.scale);
  }
  geometry(){const g=super.geometry();g.setAttribute('uv',new T.Float32BufferAttribute(this.tex,2));return g;}
}
function mapped(url,repeat=false,cutout=false){
  const mat=new T.MeshStandardMaterial({vertexColors:!cutout,roughness:.88,alphaTest:cutout?.36:0,side:cutout?T.DoubleSide:T.FrontSide});
  if(typeof document!=='undefined' && document.createElementNS){const tex=new T.TextureLoader().load(url);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('facade',8);if(repeat)tex.wrapS=tex.wrapT=T.RepeatWrapping;mat.map=tex;mat.addEventListener('dispose',()=>tex.dispose());}
  return mat;
}
function build(near,materials){
  const group=new T.Group(),clap=new TexturedBuilder(2.1),roof=new TexturedBuilder(3.2,true),board=new TexturedBuilder(3.4,true), trim=new Builder(),decalVertices=[],decalUV=[];
  function mesh(b,material,name){if(!b.triangles)return;const m=new T.Mesh(b.geometry(),material);m.name=name;m.castShadow=true;m.receiveShadow=true;group.add(m);}
  const rod=(a,b,r,color,sides=6)=>trim.rod(point(...a),point(...b),r,color,sides);
  const box=(u,y,v,w,h,d,color)=>trim.box(u,y,-v,d,w,h,0,color,{bottom:true});
  function post(u,v,lo,hi,r,col){trim.cylinder(u,lo,-v,r,hi-lo,col,8);}
  function rect(u,s,r,n){return [[u,s],[r,s],[r,n],[u,n]];}
  function prism(b,ring,y0,y1,col,cap=col){b.prism(toRing(ring),y0,y1,col,{top:cap});}
  function flat(ring,h,col){prism(roof,ring,h-.09,h+.02,col);}
  function hip(u,s,r,n,eave,rise,col){
    const ew=r-u,ns=n-s,cu=(r+u)/2,cv=(n+s)/2,span=Math.min(ew,ns)*.5;
    const a=point(u,eave,s),b=point(r,eave,s),c=point(r,eave,n),d=point(u,eave,n);
    trim.quadFacing(a,b,c,d,col,[0,-1,0]);
    const p=point(ew>=ns?u+span:cu,eave+rise,ew>=ns?cv:s+span),q=point(ew>=ns?r-span:cu,eave+rise,ew>=ns?cv:n-span);
    if(ew>=ns){roof.quadFacing(a,b,q,p,col,[0,1,0]);roof.triFacing(b,c,q,col,[0,1,0]);roof.quadFacing(c,d,p,q,col,[0,1,0]);roof.triFacing(d,a,p,col,[0,1,0]);}
    else {roof.triFacing(a,b,p,col,[0,1,0]);roof.quadFacing(b,c,q,p,col,[0,1,0]);roof.triFacing(c,d,q,col,[0,1,0]);roof.quadFacing(d,a,p,q,col,[0,1,0]);}
  }
  // q increases east on the Jefferson/bay faces; on side walls it increases toward the bay.
  const facing={s:[0,0,1],n:[0,0,-1],w:[-1,0,0],e:[1,0,0]};
  function face(side,q,y,t,push){return side==='s'?point(q,y,t-push):side==='n'?point(q,y,t+push):side==='w'?point(t-push,y,q):point(t+push,y,q);}
  function patch(side,q,t,y,w,h,color,out=.065){
    const f=(a,b)=>face(side,q+a,y+b,t,out);trim.quadFacing(f(-w/2,0),f(w/2,0),f(w/2,h),f(-w/2,h),color,facing[side]);
  }
  function window(side,q,t,y,w,h,frame,panes=2){
    patch(side,q,t,y,w,h,frame,.07);
    const glass=rgb(near?'#48626a':'#405862');patch(side,q,t,y+.095,w-.19,h-.19,glass,.084);
    if(!near)return;
    patch(side,q,t,y+h*.51,w-.19,h*.43,rgb('#77898a'),.09);patch(side,q,t,y+.10,w-.19,h*.16,rgb('#3c5155'),.092);
    for(let i=1;i<panes;i++)patch(side,q-w/2+i*w/panes,t,y,.057,h,frame,.12);
    patch(side,q,t,y-.06,w+.10,.08,frame,.12);
  }
  function door(side,q,t,w,col,glazed=false,base=3.72){
    patch(side,q,t,base,w,2.22,col);if(near){if(glazed)patch(side,q,t,base+.75,w*.72,1.25,rgb('#41616b'),.083);patch(side,q+w*.30,t,base+1.01,.07,.18,white,.11);}
  }
  function porthole(u,v,y,r,frame){
    const z=-v;for(let i=0;i<24;i++){const at=(a,r,off)=>[u+Math.cos(a)*r,y+Math.sin(a)*r,z+off];const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
      trim.quadFacing(at(a,r,.088),at(b,r,.088),at(b,r*.76,.088),at(a,r*.76,.088),frame,[0,0,1]);trim.triFacing([u,y,z+.095],at(a,r*.76,.095),at(b,r*.76,.095),rgb('#364f59'),[0,0,1]);}
    if(near)patch('s',u,v,y-.016,r*1.42,.047,white,.11);
  }
  function rail(a,b,h,col,spacing=1.8){
    const len=Math.hypot(a[0]-b[0],a[1]-b[1]),n=Math.max(1,Math.ceil(len/spacing));
    for(const y of [h+.50,h+1.0])rod([a[0],y,a[1]],[b[0],y,b[1]],.041,col);
    for(let i=0;i<=n;i++)post(a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n,h,h+1.01,.045,col);
  }
  function sign(side,q,t,y,w,h,index){
    const f=(a,b)=>face(side,q+a,y+b,t,.134);const corners=[f(-w/2,0),f(w/2,0),f(w/2,h),f(-w/2,h)];
    const ux=(index%2)*.5,vy=index<2?.5:0;const uv=[[ux,vy],[ux+.5,vy],[ux+.5,vy+.5],[ux,vy+.5]];
    if(side==='n')for(const p of uv)p[0]=2*ux+.5-p[0];
    for(const i of [0,1,2,0,2,3]){decalVertices.push(...corners[i]);decalUV.push(uv[i][0]*.5,uv[i][1]);}
  }
  for(const [name,ring,eave] of clubParts){
    const color=name.startsWith('red')?red:blue;
    prism(clap,ring,2.62,eave,wall);flat(ring,eave,asphalt);
    if(name!=='east-annex'){prism(trim,ring,3.47,3.68,color);prism(trim,ring,eave-.14,eave+.017,color);}
  }
  hip(15.0,6.45,27.82,24.97,10.20,2.01,slate);
  hip(41.12,-1.86,53.12,11.96,10.90,2.89,brown);
  hip(32.03,30.95,42.40,43.93,10.31,.98,brown);
  // Low diagonal beach-side boat shed. Its clipped western end follows the path.
  const shed=clubParts.find(p=>p[0]==='blue-beach-house')[1];
  const peak=point(2.92,8.55,31.97), peak2=point(7.22,8.55,36.31);
  const sh=shed.map(([u,v])=>point(u,7.59,v));
  roof.triFacing(sh[0],sh[1],peak2,slate,[0,1,0]);roof.quadFacing(sh[1],sh[2],peak,peak2,slate,[0,1,0]);
  roof.triFacing(sh[2],sh[3],peak,slate,[0,1,0]);roof.triFacing(sh[3],sh[4],peak,slate,[0,1,0]);roof.quadFacing(sh[4],sh[0],peak2,peak,slate,[0,1,0]);
  for(const [i,[u,v,r,eave,top]] of cupolas.entries()){
    const ring=polygon8(u,v,r),base=i?10.24:6.04;prism(clap,ring,base,eave,wall);
    for(let j=0;j<8;j++){
      const a=ring[j],b=ring[(j+1)%8],x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
      const dir=new T.Vector3(x-u,0,v-z).normalize(),slide=(j,y,dist)=>point(j[0]+dir.x*dist,y,j[1]-dir.z*dist);
      const mk=(aa,bb,l,h,off,col)=>trim.quadFacing(slide(aa,l,off),slide(bb,l,off),slide(bb,h,off),slide(aa,h,off),col,[dir.x,0,dir.z]);
      const ax=[a[0]*.87+b[0]*.13,a[1]*.87+b[1]*.13],bx=[a[0]*.13+b[0]*.87,a[1]*.13+b[1]*.87];
      mk(ax,bx,eave-(i?1.28:2.22),eave-.25,.025,blue);mk([.94*ax[0]+.06*bx[0],.94*ax[1]+.06*bx[1]],[.06*ax[0]+.94*bx[0],.06*ax[1]+.94*bx[1]],eave-(i?1.18:2.08),eave-.37,.032,rgb('#627a85'));
      roof.triFacing(point(u+(a[0]-u)*1.11,eave+.04,v+(a[1]-v)*1.11),point(u+(b[0]-u)*1.11,eave+.04,v+(b[1]-v)*1.11),point(u,top,v),i?slate:brown,[0,1,0]);
    }
    if(near)post(u,v,top,top+.51,.034,iron);
  }
  // Visible arrays and filtered close-up roof equipment break up the low rectangular roof planes.
  for(const [x,z,w,d,n] of [[10.1,3.3,6.3,1.0,3],[30.7,1.6,3.2,.9,2],[46.7,15.5,4.6,.8,3]]){
    const y=x<15?10.79:x<40?10.99:10.08;
    for(let k=0;k<n;k++){box(x,y,z+k*3.67,w,.13,d,rgb('#65717c'));if(near){for(let i=1;i<6;i++)box(x-w/2+i*w/6,y+.13,z+k*3.67,.035,.01,d,asphalt);}}
  }
  // Dolphin Club, Jefferson Street: recessed sheltered entry, two bull's-eyes and hopper windows.
  porthole(2.83,.08,6.42,.54,blue);porthole(16.86,-1.09,6.82,.56,blue);
  window('s',11.20,.10,8.89,6.03,.97,blue,4);
  // Narrow projecting head shades and their brackets register the upper windows.
  for(const [u,v,w,y] of [[11.20,.10,6.30,9.98],[22.19,-1.09,9.08,10.91]]) {
    box(u,y,v-.17,w,.11,.42,white);box(u,y-.07,v-.36,w,.085,.055,blue);
    if(near)for(const k of [-.48,0,.48])rod([u+k*w,y-.27,v-.02],[u+k*w,y,v-.32],.036,iron);
  }
  for(const [u,v,y] of [[.52,.08,9.18],[15.43,-1.09,12.0],[28.01,-1.09,12.0]])box(u,3.66,v-.062,.11,y-3.66,.085,blue);
  for(const [q,w] of [[19.25,2.05],[22.15,2.72],[25.03,2.37]])window('s',q,-1.09,9.52,w,1.19,blue,2);
  for(const q of [21.03,23.86])window('s',q,-1.09,6.12,2.35,1.35,blue,2);
  // The Jefferson frontage has different glazing on the two wings. Each image
  // occupies only the pane; siding, frames, shades and recesses remain geometry.
  if(near){
    // Signs use the left half of the decal atlas and glazing uses the right.
    function pane(u,v,y,w,h,index,round=false){
      const x=(index%2)*.5,top=1-Math.floor(index/2)*.25;
      function corner(s,t){
        decalVertices.push(...face('s',u+(s-.5)*w,y+t*h,v,.128));
        decalUV.push(.5+(x+.006+s*.488)*.5,top-.245+t*.240);
      }
      if(round){
        for(let i=0;i<32;i++){
          const a=i*Math.PI/16,b=a+Math.PI/16;
          corner(.5,.5);corner(.5+Math.cos(a)*.5,.5+Math.sin(a)*.5);corner(.5+Math.cos(b)*.5,.5+Math.sin(b)*.5);
        }
      }else for(const [s,t] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]])corner(s,t);
    }
    pane(11.20,.10,9.00,5.83,.75,0);
    for(const [i,[u,w]] of [[19.25,2.05],[22.15,2.72],[25.03,2.37]].entries())pane(u,-1.09,9.62,w-.19,.99,i+1);
    for(const [i,u] of [21.03,23.86].entries())pane(u,-1.09,6.21,2.16,1.15,i+4);
    pane(16.86,-1.09,6.82-.42,.84,.84,6,true);pane(2.83,.08,6.42-.40,.8,.8,7,true);
    box(7.6,3.74,.012,14.4,.25,.095,blue);box(21.67,3.74,-1.15,12.7,.25,.095,blue);
  }
  door('s',13.88,.10,1.38,blue,true);if(near)sign('s',7.82,.10,5.93,2.62,2.43,0);
  hip(10.05,-2.29,15.2,.02,5.98,.67,slate);for(const u of [10.37,14.99])post(u,-2.08,3.62,5.99,.065,blue);
  if(near){
    const lo=[2.3,-1.08],hi=[10.6,-1.08];
    for(const v of [-1.08,-.24]){
      trim.quadFacing(point(lo[0],3.72,v),point(hi[0],4.18,v),point(hi[0],4.18,v+.35),point(lo[0],3.72,v+.35),asphalt,[0,1,0]);
      for(let j=0;j<5;j++){const t=j/4;post(lo[0]+8.3*t,v,3.72+.46*t,4.48+.46*t,.039,iron);}
      for(const dh of [.34,.76])rod([lo[0],3.72+dh,v],[hi[0],4.18+dh,v],.036,iron);
    }
  }
  // South End's historic street front: burgundy hipped roof, dormer, two-level wood cladding and paired doors.
  const front=-1.52;
  for(const q of [43.25,46.10,48.94,51.72]) window('s',q,front,8.83,q===51.72?.86:1.24,1.28,red,2);
  patch('s',47.18,front,7.22,11.22,.13,red,.094);door('s',42.91,front,1.58,red);door('s',47.01,front,1.78,red);porthole(49.51,front,6.25,.49,red);
  const hood=[point(41.57,6.05,-3.14),point(48.30,6.05,-3.14),point(48.30,6.54,-1.43),point(41.57,6.54,-1.43)];
  roof.quadFacing(...hood,red,[0,1,0]);trim.quadFacing(...hood,asphalt,[0,-1,0]);box(44.94,5.98,-3.14,6.73,.09,.12,red);post(42.12,-3.04,3.71,6.10,.072,white);post(47.68,-3.04,3.71,6.10,.072,white);
  const dorm=rect(46.35,-.58,48.29,1.2);prism(clap,dorm,10.97,12.19,red);window('s',47.32,-.58,11.11,1.45,.81,red,2);box(47.32,12.18,.23,2.35,.14,2.72,brown);
  if(near){sign('s',37.54,-.82,6.73,3.58,3.47,1);rail([35.03,-1.68],[42.37,-1.68],3.87,iron);}
  // Bayside glassed upper veranda above the Dolphin boat-room doors and its external blue stairs.
  const balcony=rect(15.37,24.52,25.42,27.21);prism(board,balcony,6.61,6.82,wood);box(20.4,6.63,27.22,10.09,1.02,.10,white);
  for(const q of [16.07,19.83,23.66]){window('n',q+1.12,24.62,7.88,3.34,1.65,blue,2);door('n',q+1.15,24.62,2.69,blue,true,3.28);}
  for(const q of [15.45,20.3,25.31])post(q,27.14,3.18,7.76,.11,blue);
  if(near){sign('n',20.4,27.30,6.61,5.02,1.12,2);rail([15.45,27.13],[25.34,27.13],6.83,blue);}
  window('n',9.9,17.45,7.84,5.36,1.75,blue,4);door('n',9.9,17.45,2.44,blue,true,3.11);
  for(let k=0;k<17;k++){const v=18.2+k*.275;box(14.42,3.06,v,1.49,.20+(16-k)*.203,.29,wood);}
  for(const u of [13.70,15.12])rod([u,7.30,18.1],[u,4.13,22.64],.075,blue);
  // South End's east corner projects over its boat doors. The 2012 exterior and
  // 2020 court photograph both show panes on two faces below a burgundy eave.
  prism(clap,rect(39.12,39.66,42.40,44.27),5.55,10.19,wall);
  prism(trim,rect(39.06,39.63,42.46,44.32),5.49,5.64,red);
  prism(trim,rect(39.03,39.54,42.53,44.37),10.13,10.29,red);
  for(const [q,w] of [[40.83,2.60]]) {
    window('n',q,44.27,7.75,w,1.86,red,1);window('n',q,44.27,5.95,w,1.37,red,1);
  }
  for(const q of [40.78,43.02])window('e',q,42.40,7.75,1.90,1.86,red,1);
  box(39.18,5.63,44.29,.085,4.49,.09,red);box(42.34,5.63,44.29,.085,4.49,.09,red);
  // Projecting square north bay of South End and the lower boat doorway beside it.
  window('n',33.69,43.72,7.65,1.87,1.92,red,1);window('n',37.02,43.72,7.45,3.65,2.38,red,4);
  window('n',33.70,43.72,3.55,2.05,1.61,red,2);
  window('n',36.96,43.72,3.33,3.70,2.05,white,4);window('n',40.71,43.72,3.60,2.32,1.61,red,2);
  for(const q of [34.2,38.9])window('w',q,32.22,7.57,3.67,1.90,red,2);
  prism(board,rect(35.47,43.61,39.89,44.96),7.17,7.36,red);rail([35.49,44.93],[39.86,44.93],7.35,red,.90);
  for(const q of [44.72,49.41]) {window('n',q,39.87,3.28,3.98,2.32,red,4);window('n',q,39.87,6.16,3.73,.96,red,3);}
  if(near)sign('n',47.12,39.87,7.13,3.65,1.18,3);
  for(const [q,y,w] of [[34.49,3.64,1.23],[37,3.64,2.53],[40,3.64,2.]])window('w',q,20.04,y,w,1.3,blue,2);
  for(const q of [22.22,25.45])window('n',q,42.75,5.96,2.15,1.25,blue,2);
  for(const q of [3.2,8.85,14.49])window('w',q,.5,5.69,2.10,1.39,blue,2);
  // Timber club yards follow the steps in the water-facing buildings. The sand remains visible between the piers.
  for(const [i,r] of clubYards.entries()){prism(board,r,2.36,3.14,wood);if(near){const bank=i?[[49.1,55.2],[40.4,54.0]]:[[9.6,40.4],[-2.9,31.1]];rail(bank[0],bank[1],3.14,wood);}}
  function launch(a,b,width,landing){
    const dx=b[0]-a[0],dv=b[1]-a[1],L=Math.hypot(dx,dv),right=[dv/L,-dx/L];
    const pt=(t,k)=>[a[0]+dx*t+right[0]*k,a[1]+dv*t+right[1]*k];
    const heights=t=>3.14-.66*t;
    const cuts=[0,.13,.68,.85,1];
    for(let i=0;i<cuts.length-1;i++){
      const s=cuts[i],t=cuts[i+1],w=(i===2?landing:width)/2;
      const u0=pt(s,-w),u1=pt(s,w),u2=pt(t,w),u3=pt(t,-w);
      const v=(q,h)=>point(q[0],h,q[1]);const top=[v(u0,heights(s)),v(u1,heights(s)),v(u2,heights(t)),v(u3,heights(t))];
      board.quadFacing(...top,wood,[0,1,0]);
      for(const [a,b] of [[top[0],top[3]],[top[1],top[2]],[top[2],top[3]]]){trim.rod(a,b,.13,rgb('#7f7767'),5);}
    }
    for(let i=0;i<=11;i++){
      const t=i/11, w=t>.68&&t<.85?landing/2:width/2;
      for(const k of [-1,1]){
        const [u,v]=pt(t,k*w);post(u,v,-.35,heights(t)+.28,near?.12:.11,rgb('#6b685b'));
        if(near && t<.83&&k===-1){const next=pt((i+1)/11,k*w);rod([u,heights(t)+.87,v],[next[0],heights((i+1)/11)+.87,next[1]],.049,wood);post(u,v,heights(t),heights(t)+.88,.054,wood);}
      }
    }
  }
  for(const [a,b,w,l] of clubLaunches)launch(a,b,w,l);
  if(near){
    // Upright club flagstaff shown in the cove photograph, on the Dolphin landing.
    post(-7.08,80.64,2.53,10.11,.069,white);
    trim.quadFacing(point(-7.08,9.86,80.64),point(-8.43,9.64,80.39),point(-8.43,9.05,80.39),point(-7.08,9.24,80.64),blue,[0,0,1]);
    for(let i=0;i<4;i++){const u=43.2+i*1.73;box(u+.03,3.26,47.2,.66,.26,2.92,[white,blue,red,white][i]);}
  }
  mesh(clap,materials.siding,'Horizontal painted weatherboards');mesh(roof,materials.roof,'Shingle hips, solar roofs and octagonal caps');mesh(board,materials.deck,'Club launches, landings and timber courts');mesh(trim,materials.trim,'Doors, bay windows, cupola frames and piers');
  if(decalVertices.length){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(decalVertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(decalUV,2));g.computeVertexNormals();const m=new T.Mesh(g,materials.decals);m.name='Photographed windows and club lettering';m.receiveShadow=true;group.add(m);}
  return group;
}
export function addHydeClubs(scene,world){
  const sources=(world.tiles??[]).flatMap(t=>t.hydeClubSources??t.buildings.filter(b=>clubSourceIds.has(b.id)));
  const group=new T.Group();group.name='Dolphin Club and South End Rowing Club';
  group.position.set(clubOrigin[0],0,clubOrigin[1]);group.rotation.y=clubAngle;
  if(!sources.length)return {group,replacedBuildings:[],update(){}};
  const mats={siding:mapped(new URL('./clubs-siding.webp',import.meta.url),true),roof:mapped(new URL('./clubs-shingles.webp',import.meta.url),true),deck:mapped(new URL('./clubs-dock.webp',import.meta.url),true),decals:mapped(new URL('./clubs-decals.webp',import.meta.url),false,true),trim:new T.MeshStandardMaterial({vertexColors:true,roughness:.73})};
  const close=build(true,mats),far=build(false,mats);close.name='Close boathouse exteriors';far.name='Cove silhouette';far.visible=false;group.add(close,far,sandMesh());scene.add(group);
  function update(eye){const range=close.visible?355:300;close.visible=(eye.x+2433)**2+(eye.z+1400)**2+(eye.y-8)**2<range*range;far.visible=!close.visible;}
  return {group,replacedBuildings:sources,update};
}
