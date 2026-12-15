// Ferry Plaza Farmers Market. Model the open tents, fabric aprons and displays
// in Suiren2022's 28 May 2022 photo. Colours and generic produce names vary
// by stall and do not assert a specific vendor list.
// https://commons.wikimedia.org/wiki/File:Farmers_Market_at_the_Ferry_Building_20220528_-_2.jpg
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder} from '../south-waterfront/models.js';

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
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=roleAnisotropy('sign',4);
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

function stall(b,index,signOffsets) {
  const i=index%signs.length;
  canopy(b,i);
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
      b.box(x,.02+j*.28,z,.62,.25,.46,0,oak);
      for(const y of [.04,.145,.225])b.box(x,y+j*.28,z,.65,.056,.49,0,crate);
    }
  }
  signOffsets.push(b.p.length/3);
  b.quad([.87,2.242,-1.508],[-.87,2.242,-1.508],[-.87,2.502,-1.508],[.87,2.502,-1.508],[1,1,1]);
}

export function marketGeometry(tents,surface) {
  const b=new Builder(),signOffsets=[];
  tents.forEach((t,i)=>{
    const start=b.p.length;
    stall(b,i,signOffsets);
    const cos=Math.cos(t.heading),sin=Math.sin(t.heading),y=surface(t.x,t.z,0);
    for(let k=start;k<b.p.length;k+=3){
      const x=b.p[k],z=b.p[k+2],nx=b.n[k],nz=b.n[k+2];
      b.p[k]=t.x+x*cos-z*sin;b.p[k+1]+=y;b.p[k+2]=t.z+x*sin+z*cos;
      b.n[k]=nx*cos-nz*sin;b.n[k+2]=nx*sin+nz*cos;
    }
  });
  const geo=b.geometry(),uv=new Float32Array(geo.attributes.position.count*2).fill(.03);
  signOffsets.forEach((start,i)=>{
    const top=1-((i%signs.length)*160+4)/1024,low=top-150/1024;
    uv.set([.01,low,.99,low,.99,top,.01,low,.99,top,.01,top],start*2);
  });
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  return geo;
}

export function ferryStalls(tents,surface) {
  const material=new T.MeshStandardMaterial({map:labelMap(),vertexColors:true,side:T.DoubleSide,roughness:.86});
  const mesh=new T.Mesh(marketGeometry(tents,surface),material);
  mesh.name='promenade:market';
  mesh.castShadow=true;mesh.receiveShadow=true;
  return mesh;
}

// Only table fronts are solid. Leave room for shoppers behind and beside them.
export function ferryStallContacts(tents,point) {
  const hits=[];
  for(const t of tents??[]){
    if(Math.abs(t.x-point.x)>10||Math.abs(t.z-point.z)>10)continue;
    const c=Math.cos(t.heading),s=Math.sin(t.heading);
    for(const x of [-.88,-.44,0,.44,.88]){
      hits.push({x:t.x+x*c-tableZ*s,z:t.z+x*s+tableZ*c,r:.39});
    }
  }
  return hits;
}
