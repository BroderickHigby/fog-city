// Ferry Plaza Farmers Market. Model the open tents, fabric aprons and displays
// in Suiren2022's 28 May 2022 photo. Colours and generic produce names vary
// by stall and do not assert a specific vendor list.
// https://commons.wikimedia.org/wiki/File:Farmers_Market_at_the_Ferry_Building_20220528_-_2.jpg
import * as T from 'three';
import {Builder} from '../south-waterfront/models.js';
import {createPieceView} from '../knockables/piece-view.js';
import {drawRuns} from '../knockables/runs.js';

const canvasColors = ['#eeeae0','#dfded8','#385946','#ede9df','#364257','#eee9dc'];
const signs = ['CITRUS','ORCHARD FRUIT','HERBS','STONE FRUIT','BERRIES','VEGETABLES'];
const produce = ['#e89129','#bd4823','#6c963f','#d4a43c','#8a2846','#437439'];
const rgb = color => new T.Color(color).toArray();
const frame = rgb('#9da19e'), oak=rgb('#a4764b'), crate=rgb('#c49963');
const tableZ=-.85;

function labelMap() {
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=1024;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1024,1024);
  ctx.textAlign='center';
  signs.forEach((name,i)=>{
    const top=i*160;
    ctx.fillStyle=['#183a32','#6f2d26','#223953'][i%3];ctx.fillRect(0,top,1024,158);
    ctx.fillStyle='#fff2ce';ctx.fillRect(12,top+10,1000,3);ctx.fillRect(12,top+145,1000,3);
    ctx.font='bold 33px sans-serif';ctx.fillText('FERRY PLAZA FARMERS MARKET',512,top+52);
    ctx.font='bold 72px Georgia,serif';ctx.fillText(name,512,top+124);
  });
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

function canopy(b,i) {
  const shade=rgb(canvasColors[i]);
  // Each canvas face sags between the ridges. Put the braces above head height.
  const corners=[[-1.5,-1.5],[1.5,-1.5],[1.5,1.5],[-1.5,1.5]];
  for(const [j,[x,z]] of corners.entries()){
    const [u,v]=corners[(j+1)%4];
    const edge=(t,h)=>[x+(u-x)*t,h,z+(v-z)*t];
    b.column(x*.96,z*.96,-.055,2.45,.019,.016,6,frame);
    b.box(x*.96,-.03,z*.96,.18,.23,.18,0,[.10,.11,.105]);
    for(const end of [0,1]){
      const [a,,c]=edge(end,0);
      b.beam([a*.96,2.18,c*.96],edge(.5,2.43),.024,.024,frame);
      if(!end)b.beam([a*.96,2.45,c*.96],[0,3.12,0],.034,.03,frame);
    }
    for(let k=0;k<6;k++){
      const t=k/6,s=(k+1)/6;
      const hem=f=>2.5-.045*Math.sin(f*Math.PI);
      const p=edge(t,hem(t)),q=edge(s,hem(s));
      b.tri(q,p,[0,3.19,0],shade);
      b.quad(p,q,edge(s,hem(s)-.25),edge(t,hem(t)-.25),shade);
    }
  }
}

// Smooth normals preserve the round silhouette of citrus and stone fruit at
// walking distance. The greens have pointed leaves growing out of the bunch.
const fruitShell = new T.IcosahedronGeometry(1,0).attributes.position;
function basket(b,x,y,z,color,greens,seed) {
  if(greens){
    for(let n=0;n<6;n++){
      const a=n*1.05+seed,dx=.08*Math.cos(a),dz=.08*Math.sin(a),top=y+.09+.055*Math.cos(n+seed);
      b.quad([x,y-.07,z],[x+dx+dz*.4,y+.025,z+dz-dx*.4],
        [x+dx*.82,top,z+dz*.82],[x+dx-dz*.4,y+.025,z+dz+dx*.4],color);
    }
    return;
  }
  for(let i=0;i<fruitShell.count;i++){
    const u=fruitShell.getX(i),v=fruitShell.getY(i),w=fruitShell.getZ(i);
    b.p.push(x+.081*u,y+.073*v,z+.081*w); b.n.push(u,v,w);
    const shade=.76+.22*v;
    b.c.push(color[0]*shade,color[1]*shade,color[2]*shade);
  }
}

// `part(name)` says that what follows belongs to that part of the stall (stallParts below).
function stall(b,index,signOffsets,part=()=>{}) {
  const i=index%signs.length;
  part('canopy');
  canopy(b,i);
  signOffsets.push(b.p.length/3);
  b.quad([.87,2.242,-1.508],[-.87,2.242,-1.508],[-.87,2.502,-1.508],[.87,2.502,-1.508],[1,1,1]);
  part('table');
  const apron=rgb(['#284838','#714337','#34434c','#ae895e'][index%4]);
  // Table skirt with pleats and oak rim.
  b.box(0,.014,tableZ,2.5,.726,.76,0,apron);
  b.box(0,.74,tableZ,2.54,.05,.8,0,oak);
  for(let j=0;j<21;j++){
    const x=-1.25+j*2.5/21;
    b.quad([x,.02,-1.232],[x+.04,.02,-1.263],[x+.055,.74,-1.233],[x+.01,.74,-1.232],apron);
  }
  const fruit=rgb(produce[i]),contrast=rgb(['#d45216','#829d34','#385325','#c24428','#542750','#7e9e42'][i]);
  for(let bin=0;bin<5;bin++){
    const cx=(bin-2)*.492;
    part('tray-'+bin);
    b.box(cx,.79,tableZ,.47,.11,.69,0,oak);
    for(const s of [-1,1]){
      b.box(cx+s*.223,.88,tableZ,.024,.095,.69,0,crate);
      b.box(cx,.88,tableZ+s*.334,.47,.068,.02,0,crate);
    }
    for(let r=0;r<4;r++)for(let c=0;c<3;c++){
      const seed=bin*7+c*3+r+index,drift=Math.sin(seed*4);
      const x=cx+(c-1)*.139+.007*drift,z=tableZ+(r-1.5)*.156;
      const color=(bin===1||bin===4?contrast:fruit).map(v=>v*(.94+.15*drift));
      basket(b,x,.964+.012*drift,z,color,i===2||i===5,seed);
    }
  }
  for(const s of [-1,1]){
    for(let j=0;j<2+(i%2);j++){
      const x=s*.99,z=.95;
      part('crate-'+(s<0?'left-':'right-')+j);
      b.box(x,.02+j*.28,z,.62,.25,.46,0,oak);
      for(const y of [.04,.145,.225])b.box(x,y+j*.28,z,.65,.056,.49,0,crate);
    }
  }
}

// What a stall comes apart into when a car hits it: each part's weight row (knockables/weights.mjs) and
// the middle of its base in the stall's own frame.
export function stallParts(index) {
  const parts=[{name:'canopy',kind:'stall-canopy',x:0,y:-.055,z:0},{name:'table',kind:'stall-table',x:0,y:0,z:tableZ}];
  for(let bin=0;bin<5;bin++)parts.push({name:'tray-'+bin,kind:'stall-tray',x:(bin-2)*.492,y:.79,z:tableZ,on:'table'});
  for(const s of [-1,1])for(let j=0;j<2+(index%signs.length%2);j++)
    parts.push({name:'crate-'+(s<0?'left-':'right-')+j,kind:'stall-crate',x:s*.99,y:.02+j*.28,z:.95});
  return parts;
}

/** `runs`, when given, gains the vertices of every part: {key,start,count}. */
export function marketGeometry(tents,surface,runs=null) {
  const b=new Builder(),signOffsets=[];
  const mark=(tent,name)=>{
    const at=b.p.length/3,last=runs.at(-1);
    if(last)last.count=at-last.start;
    if(name)runs.push({key:stallKey(tent,name),start:at,count:0});
  };
  tents.forEach((t,i)=>{
    const start=b.p.length;
    stall(b,i,signOffsets,runs?name=>mark(i,name):undefined);
    const cos=Math.cos(t.heading),sin=Math.sin(t.heading),y=surface(t.x,t.z,0);
    for(let k=start;k<b.p.length;k+=3){
      const x=b.p[k],z=b.p[k+2],nx=b.n[k],nz=b.n[k+2];
      b.p[k]=t.x+x*cos-z*sin;b.p[k+1]+=y;b.p[k+2]=t.z+x*sin+z*cos;
      b.n[k]=nx*cos-nz*sin;b.n[k+2]=nx*sin+nz*cos;
    }
  });
  if(runs)mark();
  const geo=b.geometry(),uv=new Float32Array(geo.attributes.position.count*2).fill(.03);
  signOffsets.forEach((start,i)=>uv.set(signUv(i),start*2));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  return geo;
}
function signUv(i) {
  const top=1-((i%signs.length)*160+4)/1024,low=top-150/1024;
  return [.01,low,.99,low,.99,top,.01,low,.99,top,.01,top];
}

/** One part of stall `index` on its own, standing on the middle of its base. */
export function stallPartGeometry(index,part) {
  const all=new Builder(),b=new Builder(),signOffsets=[],runs=[];
  stall(all,index,signOffsets,name=>{
    const at=all.p.length/3;
    if(runs.length)runs.at(-1).end=at;
    runs.push({name,start:at,end:0});
  });
  runs.at(-1).end=all.p.length/3;
  const run=runs.find(r=>r.name===part.name);
  for(let k=run.start*3;k<run.end*3;k+=3){
    b.p.push(all.p[k]-part.x,all.p[k+1]-part.y,all.p[k+2]-part.z);
    b.n.push(all.n[k],all.n[k+1],all.n[k+2]);
    b.c.push(all.c[k],all.c[k+1],all.c[k+2]);
  }
  const geo=b.geometry(),uv=new Float32Array(geo.attributes.position.count*2).fill(.03);
  if(part.name==='canopy')uv.set(signUv(index),(signOffsets[0]-run.start)*2);
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  return geo;
}

const stallKey=(tent,name)=>'stall:'+tent+':'+name;
const place=(t,{x,y,z},base)=>{
  const c=Math.cos(t.heading),s=Math.sin(t.heading);
  return {x:t.x+x*c-z*s,y:base+y,z:t.z+x*s+z*c,yaw:-t.heading};
};

/** The stalls' parts for the knockables (knockables/knocks.mjs): the car that hits a stall takes it apart. */
export function stallSource(tents,surface) {
  const items=tents.map((t,i)=>{
    const base=surface(t.x,t.z,0);
    const item=part=>({key:stallKey(i,part.name),kind:part.kind,...place(t,part,base)});
    const parts=stallParts(i);
    return {t,list:parts.filter(p=>!p.on).map(part=>({
      ...item(part),
      ...(part.kind==='stall-canopy'?{feet:[[-1.44,-1.44],[1.44,-1.44],[1.44,1.44],[-1.44,1.44]].map(([x,z])=>({...place(t,{x,y:0,z},base),r:.1}))}:{}),
      ...(part.name==='table'?{parts:parts.filter(p=>p.on==='table').map(item)}:{}),
    }))};
  });
  return {near(point,reach){
    const out=[];
    for(const {t,list} of items)if(Math.abs(t.x-point.x)<reach+2.5&&Math.abs(t.z-point.z)<reach+2.5)out.push(...list);
    return out;
  }};
}

/** The market. With `knocks` its stalls come apart: update() each frame. */
export function ferryStalls(tents,surface,knocks=null) {
  const material=new T.MeshStandardMaterial({map:labelMap(),vertexColors:true,side:T.DoubleSide,roughness:.86});
  const runs=knocks?[]:null;
  const mesh=new T.Mesh(marketGeometry(tents,surface,runs),material);
  mesh.name='promenade:market';
  mesh.castShadow=true;mesh.receiveShadow=true;
  const dispose=()=>{mesh.geometry.dispose();material.map.dispose();material.dispose();};
  if(!knocks||!tents.length)return {mesh,update(){},dispose};
  knocks.add(stallSource(tents,surface));
  let pieces=null,seen=knocks.changes();
  const gone=new Set();
  // (the struck parts leave the one market mesh)
  const redraw=()=>drawRuns(mesh,material,runs,key=>gone.has(key));
  return {mesh,dispose(){pieces?.clear();dispose();},update(){
    if(seen!==knocks.changes()){
      seen=knocks.changes();
      let changed=false;
      if(gone.size&&![...gone].some(key=>knocks.knocked(key))){pieces.clear();gone.clear();changed=true;}
      tents.forEach((t,i)=>{
        for(const part of stallParts(i)){
          const key=stallKey(i,part.name);
          if(gone.has(key)||!knocks.knocked(key))continue;
          gone.add(key);changed=true;
          const loose=new T.Mesh(stallPartGeometry(i,part),material);
          loose.castShadow=loose.receiveShadow=true;
          pieces??=createPieceView(mesh.parent,'promenade:market-loose');
          pieces.add(key,[loose],place(t,part,0));
        }
      });
      if(changed)redraw();
    }
    pieces?.update(knocks);
  }};
}

// Only table fronts are solid. Leave room for shoppers behind and beside them. A table the car can move
// is marked with its key (`knock`), and is no longer in the way once it has gone.
export function ferryStallContacts(tents,point,knocks=null) {
  const hits=[];
  (tents??[]).forEach((t,i)=>{
    if(Math.abs(t.x-point.x)>10||Math.abs(t.z-point.z)>10)return;
    const knock=stallKey(i,'table');
    if(knocks?.knocked(knock))return;
    const c=Math.cos(t.heading),s=Math.sin(t.heading);
    for(const x of [-.88,-.44,0,.44,.88]){
      hits.push({x:t.x+x*c-tableZ*s,z:t.z+x*s+tableZ*c,r:.39,...(knocks?{knock}:{})});
    }
  });
  return hits;
}
