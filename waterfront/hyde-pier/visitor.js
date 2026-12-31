// National Register 75000172, section 7: twelve paired Hyde bays and five triple
// bays on Jefferson, a level four-storey roof above the sloping street grades.
// The brick, windows and public-door materials use photographs by NPS/C. Fenton
// and NPS at https://www.nps.gov/safr/planyourvisit/the-visitor-center.htm.
import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {housesIn} from '../../src/sim/pack.ts';
import {WAREHOUSE,HASLETT_SOURCES,location,rectangle,width,depth,well,roofY} from './visitor-site.mjs';
import {runSteps} from '../air-perf/steps.mjs';

const masonryURL=new URL('./visitor-masonry.webp',import.meta.url).href;
const distantURL=new URL('./visitor-distant.webp',import.meta.url).href;
const detailURL=new URL('./visitor-frontage.webp',import.meta.url).href;
const roofURL=new URL('./visitor-roof.webp',import.meta.url).href;
const colors=Object.fromEntries(Object.entries({
 brick:'#9d604f',cornice:'#a86651',darkBrick:'#865442',coping:'#99634f',shadow:'#4b4138',glass:'#687c7e',
 blue:'#344755',brass:'#9c9482',border:'#b8bcb4',roof:'#9b9b8c',darkRoof:'#686b61',metal:'#a6a59b',
 courtyard:'#c3c0b4',vent:'#898a80',black:'#463d33',cream:'#c7caba'
}).map(([key,value])=>[key,rgb(value)]));
const point=(x,y,z)=>{const [u,v]=location(x,z);return [u,y,v];};
const sides={
 north:{len:width,bays:5,n:3,local:(s,o)=>[width-s,-o]},
 west:{len:depth,bays:12,n:2,local:(s,o)=>[-o,s]},
 south:{len:width,bays:5,n:3,local:(s,o)=>[s,depth+o]},
 east:{len:depth,bays:12,n:2,local:(s,o)=>[width+o,depth-s]}
};
function layerData(){return {position:[],uv:[],colors:[],tint:null};}
function tri(layer,pts,uv){for(let j=0;j<3;j++){layer.position.push(...pts[j]);layer.uv.push(...uv[j]);if(layer.tint)layer.colors.push(...layer.tint);}}
function quad(layer,pts,uv){for(const set of [[0,1,2],[0,2,3]])tri(layer,set.map(i=>pts[i]),set.map(i=>uv[i]));}
function makeLayer(d,mat){
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(d.position,3));
 if(d.colors.length)g.setAttribute('color',new T.Float32BufferAttribute(d.colors,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(d.uv,2));g.computeVertexNormals();g.computeBoundingSphere();
 const m=new T.Mesh(g,mat);m.receiveShadow=true;return m;
}
function surface(url,boost){
 const mat=new T.MeshStandardMaterial({color:new T.Color(boost,boost,boost),roughness:.87,side:T.DoubleSide});
 if(typeof document!=='undefined'){
  const t=new T.TextureLoader().load(url,tex=>{tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;mat.map=tex;mat.needsUpdate=true;});
  mat.addEventListener('dispose',()=>t.dispose());
 }
 return mat;
}
function facing(side){return (s,y,o=0)=>{const [x,z]=side.local(s,o);return point(x,y,z);};}
function strip(b,p,l,r,lo,hi,o,colour){
 b.panel(p(l,lo,o),p(r,lo,o),p(r,hi,o),p(l,hi,o),colour);
}
function ledge(b,p,left,right,lo,hi,inner,outer,color){
 strip(b,p,left,right,lo,hi,outer,color);
 for(const h of [lo,hi])b.panel(p(left,h,inner),p(right,h,inner),p(right,h,outer),p(left,h,outer),color);
 for(const s of [left,right])b.panel(p(s,lo,inner),p(s,hi,inner),p(s,hi,outer),p(s,lo,outer),color);
}
function painted(layer,p,l,r,lo,hi,off,box){
 const [u,v,w,h]=box,x=(u+1)/1024,y=(v+1)/1024,dx=(w-2)/1024,dy=(h-2)/1024;
 quad(layer,[p(l,lo,off),p(r,lo,off),p(r,hi,off),p(l,hi,off)],[[x,1-y-dy],[x+dx,1-y-dy],[x+dx,1-y],[x,1-y]]);
}
const levels=[2.70,7.94,11.18,14.40,18.38];
function archCell(layer,p,s,span,row,variant,near,northGround=false){
 const lo=levels[row],h=levels[row+1]-lo;
 const uv=(u,v)=>[(variant+.002+.996*u)/4,1-(row+1-.002-.996*v)/4];
 const surface=(u,v,off)=>p(s+u*span,lo+h*v,off);
 const polygon=(pairs,offs)=>{
  const ps=pairs.map(([u,v],i)=>surface(u,v,typeof offs==='number'?offs:offs[i])),us=pairs.map(([u,v])=>uv(u,v));
  if(pairs.length===3)tri(layer,ps,us);else quad(layer,ps,us);
 };
 if(!near){polygon([[0,0],[1,0],[1,1],[0,1]],0);return;}
 // The photos contain the brick lintel, recess and interior glass. Recess the
 // glass polygon, with returns through the thickness of the wall at close range.
 const l=northGround?.392:.32,r=northGround?.605:.66,bot=northGround?.205:row===0?.095:.105,shoulder=northGround?.705:row===0?.70:.73,apex=shoulder+.085;
 const edges=[[l,shoulder],[l+.035,shoulder+.046],[(l+r)/2,apex],[r-.034,shoulder+.043],[r,shoulder]];
 polygon([[0,0],[l,0],[l,1],[0,1]],0);
 polygon([[r,0],[1,0],[1,1],[r,1]],0);
 polygon([[l,0],[r,0],[r,bot],[l,bot]],0);
 for(let i=1;i<edges.length;i++){
  const a=edges[i-1],e=edges[i];
  polygon([a,e,[e[0],1],[a[0],1]],0);
  polygon([[a[0],bot],[e[0],bot],e,a],-.19);
  polygon([a,e,e,a],[0,0,-.19,-.19]);
 }
 for(const u of [l,r])polygon([[u,bot],[u,shoulder],[u,shoulder],[u,bot]],[0,0,-.19,-.19]);
 polygon([[l,bot],[r,bot],[r,bot],[l,bot]],[0,0,-.19,-.19]);
}
function facade(b,masonry,key,near){
 const side=sides[key],p=facing(side),unit=side.len/(side.bays*side.n),front=key==='north';
 for(let i=0;i<side.bays*side.n;i++){
  const phys=side.len-(i+.5)*unit;
  for(let j=0;j<4;j++){
   if(j===0&&front&&(Math.abs(phys-5.45)<.8||Math.abs(phys-23.34)<.8))continue;
   const northGround=front&&j===0,variant=northGround?2+(i%2):j===0?i%2:((i+2*j)*7)%4;
   masonry.tint=front?(northGround?[.78,.79,.8]:[.47,.34,.46]):key==='west'?[1,.91,.90]:[1,1,1];
   archCell(masonry,p,i*unit,unit,j,variant,near,northGround);
  }
 }
 const top=(key==='west'||key==='east')?18.88:roofY;
 strip(b,p,0,side.len,18.38,top,.015,colors.cornice);
 if(!near)return;
 for(const [h,w,projection] of [[7.90,.20,.090],[14.38,.16,.115],[18.34,.14,.14],[18.54,.082,.125]])
  ledge(b,p,0,side.len,h,h+w,0,projection,colors.cornice);
 ledge(b,p,0,side.len,top-.09,top+.025,0,.095,colors.coping);
 for(let i=0;i<=side.bays;i++){
  const s=i*side.len/side.bays,l=Math.max(0,s-.155),r=Math.min(side.len,s+.155);
  ledge(b,p,l,r,8.10,18.35,0,.15,colors.darkBrick);
  ledge(b,p,Math.max(0,l-.052),Math.min(side.len,r+.052),17.68,18.38,0,.19,colors.cornice);
 }
 if(key==='west'||key==='east')for(let i=1;i<12;i+=2)ledge(b,p,i*unit*2-.75,i*unit*2+.77,top,top+.22,-.17,.045,colors.coping);
}
function baseBlock(b,x,z,w,d,lo,hi,body,cap=body){b.prism(rectangle(x,z,x+w,z+d),lo,hi,body,{top:cap,bottom:true});}
function roof(b,data,near){
 const floor=well.floorY,Y=18.48;
 function section(l,n,r,s){
  const pts=[[l,n],[l,s],[r,s],[r,n]];
  quad(data,pts.map(([x,z])=>point(x,Y,z)),pts.map(([x,z])=>[x/width,1-z/depth]));
 }
 section(0,0,width,well.north);section(0,well.south,width,depth);
 section(0,well.north,well.left,well.south);section(well.right,well.north,width,well.south);
 const ring=[[well.left,well.north],[well.right,well.north],[well.right,well.south],[well.left,well.south]];
 for(let i=0;i<4;i++){
  const [x,z]=ring[i],[a,e]=ring[(i+1)%4],len=Math.hypot(a-x,e-z);
  const p=(s,h)=>point(x+(a-x)*s/len,h,z+(e-z)*s/len);
  b.panel(p(0,floor),p(len,floor),p(len,Y+.14),p(0,Y+.14),colors.courtyard);
  if(near){
   const n=Math.max(2,Math.round(len/3.3));
   const tx=(a-x)/len,tz=(e-z)/len;
   const v=(s,h)=>point(x+tx*s-tz*.035,h,z+tz*s+tx*.035);
   for(let j=0;j<n;j++)for(const h of [9.4,12.75,16.08]){
    const c=(j+.5)*len/n;
    b.panel(v(c-.65,h),v(c+.65,h),v(c+.65,h+1.22),v(c-.65,h+1.22),colors.glass);
   }
  }
 }
 b.prism(rectangle(well.left,well.north,well.right,well.south),floor-.15,floor,colors.darkRoof);
 for(const [x,z,w,d,h] of [[21.45,11.85,2.7,4.0,1.0],[29.1,12.14,2.7,3.9,.82],[31.55,11.64,8.5,2.9,.84],[32.7,21.5,4.4,2.0,.83],[36.5,21.1,2.1,3.4,.63],[21.61,68.84,9.45,1.23,.4],[22.3,70.4,6.5,2.4,.93],[22.7,74.0,7.05,2.85,.98],[23,78.15,6.42,2.6,.9]]){
  baseBlock(b,x,z,w,d,Y,Y+h,colors.metal,colors.darkRoof);
  if(near&&w>2)for(let i=0;i<Math.floor(w/1.8);i++){
   const [u,v]=location(x+1+i*1.8,z+d*.50);
   b.cylinder(u,Y+h+.005,v,Math.min(d*.32,.66),.08,colors.vent,12);
  }
 }
 if(near){
  for(const x of [4.8,13.2,21.0,30.6,38.1,46.9])for(const z of [6.4,25.0,44.4,63.4]){
   if(x>well.left-1&&x<well.right+1&&z>well.north-1&&z<well.south+1)continue;
   const [u,v]=location(x,z);b.cylinder(u,Y,v,.26,.29,colors.metal,6);b.cylinder(u,Y+.26,v,.31,.11,colors.vent,7);
  }
 }
}
function features(b,art,near){
 const n=facing(sides.north),w=facing(sides.west);
 // Each plate is a separate flat surface, with its own images from the NPS view.
 for(const [x0,x1,img] of [[4.9,10.65,[0,515,510,110]],[45.89,52.28,[0,628,510,95]],[60.52,66.84,[0,726,510,82]]]){
  ledge(b,w,x0-.13,x1+.13,18.47,19.54,-.24,.02,colors.brick);
  painted(art,w,x0,x1,18.60,19.39,.035,img);
  if(near)for(let i=0;i<4;i++){
   const s=x0+(i+.5)*(x1-x0)/4,a=w(s,19.51,-.14),e=w(s,20.25,.10),g=w(s,20.24,.42),h=w(s,20.03,.53);
   b.rod(a,e,.023,colors.shadow,5);b.rod(e,g,.022,colors.shadow,5);b.rod(g,h,.024,colors.shadow,5);b.cylinder(h[0],h[1]-.08,h[2],.12,.083,colors.cream,8);
  }
 }
 // Entrance occupies one opening, under the sailing-ship blade.
 function opening(center,isPark){
  const c=width-center,u=width/15,l=c-u*.5,r=c+u*.5;
  strip(b,n,l,r,2.70,7.94,-.205,colors.brick);
  const la=l+.23,ri=r-.23;
  painted(art,n,la,ri,3.36,5.55,-.16,[0,257,512,250]);
  painted(art,n,la,ri,5.55,7.21,-.16,[0,0,512,256]);
  ledge(b,n,l,la,2.7,7.94,-.23,0,colors.brick);ledge(b,n,ri,r,2.7,7.94,-.23,0,colors.brick);
  ledge(b,n,la,ri,7.21,7.94,-.23,0,colors.brick);
  for(const [a,e] of [[l,la],[ri,r]])painted(art,n,a,e,2.71,7.94,.014,[520,431,15,216]);
  painted(art,n,la,ri,7.21,7.94,.014,[520,431,244,49]);
  if(isPark)painted(art,n,c-.94,c+.94,5.58,5.94,-.138,[520,318,246,96]);
 }
 opening(width/15*1.5,true);opening(width/15*6.5,false);
 const blade=(o,y,s)=>point(6.10+o*.75+s*.038,y,-o+s*.028);
 for(const [lo,hi,box] of [[6.95,7.70,[516,0,250,144]],[6.08,6.89,[516,149,250,134]]]){
  b.prism([[.10,-1],[1.20,-1],[1.20,1],[.10,1]].map(([o,s])=>{const [x,,z]=blade(o,0,s);return [x,z];}),lo,hi,colors.black,{bottom:true});
  for(const s of [-1,1]){
   const q=(o,y)=>blade(s===-1?1.30-o:o,y,s*1.20);
   painted(art,q,.10,1.2,lo+.009,hi-.009,0,box);
  }
 }
 const plaque=width-2.83;painted(art,n,plaque-.28,plaque+.28,4.53,5.15,.06,[520,663,116,133]);
 if(near){
  const easel=width-7.76;ledge(b,n,easel-.25,easel+.25,3.49,4.85,.33,.48,colors.black);
  painted(art,n,easel-.22,easel+.22,3.54,4.80,.49,[645,663,120,133]);
  for(const offset of [-.18,.18])ledge(b,n,easel+offset-.035,easel+offset+.035,3.30,3.56,.31,.52,colors.black);
 }
 // Projecting metal hotel canopy, its rounded outer fascia and the two legs.
 const l=17.55,r=26.70,inset=.90,proj=2.32;
 const canopy=[[l,0],[r,0],[r,-1.46],[r-.15,-1.90],[r-.42,-2.19],[r-inset,-proj],[l+inset,-proj],[l+.42,-2.19],[l+.15,-1.90],[l,-1.46]];
 b.prism(canopy.map(([x,z])=>location(x,z)),6.20,6.87,colors.blue,{top:colors.black,bottom:true});
 painted(art,n,width-r+inset,width-l-inset,6.26,6.78,proj+.014,[0,819,766,98]);
 for(const x of [l+.60,r-.60]){
  const [a,c]=location(x,-1.81);b.cylinder(a,3.31,c,.095,2.9,colors.brass,8);
 }
 // An enameled blade projects on a diagonal from the northwest corner. Each
 // long side presents the tall painted name to its approach along the street.
 const axis=[-.7071,-.7071],cross=[.7071,-.7071];
 function sign(s,y,o){return point(-.09+s*axis[0]+o*cross[0],y,-.09+s*axis[1]+o*cross[1]);}
 function shell(l,r,low,high,thickness,col){
  const ring=[[l,-thickness],[r,-thickness],[r,thickness],[l,thickness]].map(([s,o])=>[sign(s,0,o)[0],sign(s,0,o)[2]]);
  b.prism(ring,low,high,col,{top:col,bottom:true});
 }
 shell(.10,1.75,9.94,15.4,.17,colors.blue);
 for(const off of [-.176,.176]){
  const q=(u,h)=>sign(off<0?1.85-u:u,h,off);painted(art,q,.10,1.75,10.00,15.35,0,[772,0,252,810]);
 }
 shell(.025,1.85,15.37,15.65,.28,colors.border);shell(.01,1.88,9.74,10.0,.30,colors.border);
 if(near)for(const h of [10.01,10.67,15.14])shell(.045,1.8,h,h+.071,.21,colors.brass);
}
export const addHaslettWarehouse=(...given)=>runSteps(haslettWarehouseSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* haslettWarehouseSteps(scene,world){
 const records=new Map();
 for(const t of world.tiles)for(const v of [...(t.haslettSources||[]),...housesIn(t,HASLETT_SOURCES)])records.set(v.id,v);
 if(!records.has(WAREHOUSE))return {replacedBuildings:[],update(){}};
 const group=new T.Group();group.name='Haslett Warehouse, Argonaut Hotel and National Park visitor center';
 const masonry=surface(masonryURL,1.15),details=surface(detailURL,1.6),rooftop=surface(roofURL,1.05);
 masonry.vertexColors=true;
 const distant=surface(distantURL,1.15);distant.vertexColors=true;
 const solid=new T.MeshStandardMaterial({vertexColors:true,roughness:.86});
 const lod=[];
 for(const near of [true,false]){
  const b=new Builder(),walls=layerData(),art=layerData(),top=layerData();
  for(const k of Object.keys(sides)){facade(b,walls,k,near);yield;}
  roof(b,top,near);features(b,art,near);
  yield;
  const g=new T.Group();g.name=near?'Recessed warehouse windows':'Static warehouse silhouette';
  const mesh=new T.Mesh(b.geometry(),solid);mesh.castShadow=near;mesh.receiveShadow=true;
  g.add(mesh,makeLayer(walls,near?masonry:distant),makeLayer(art,details),makeLayer(top,rooftop));g.visible=near;group.add(g);lod.push(g);
  yield;
 }
 scene.add(group);
 const [cx,cz]=location(width*.5,depth*.5);
 return {replacedBuildings:[...records.values()],group,update(eye){
  const d=(eye.x-cx)**2+(eye.z-cz)**2+(eye.y-12)**2;const near=d<(lod[0].visible?260:225)**2;
  lod[0].visible=near;lod[1].visible=!near;
 }};
}
